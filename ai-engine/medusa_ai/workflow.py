"""The real LangGraph workflow. No checkpointer, tracing, tools, or autonomous actions."""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
import re
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context
from pydantic import BaseModel, ConfigDict, Field

from .providers import Classifier
from .rules import EXPLANATIONS, RULE_VERSION, detect
from .text import Excerpt, identify, minimize, normalize


class Candidate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    category: str
    quote: str = Field(min_length=4, max_length=320)


class ProviderOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidates: list[Candidate] = Field(max_length=12)


class State(TypedDict, total=False):
    excerpt: str
    hint: str
    minimized: str
    allowed: bool
    language: str
    language_method: str
    normalized: str
    offsets: list
    local: list
    optional: object
    fallback: str
    source: str
    version: str
    result: dict


async def analyze(
    data: Excerpt, *, allow_external: Callable[[], Awaitable[bool]] | None = None,
    provider: Classifier | None = None,
    local_model: Classifier | None = None,
) -> dict:
    async def validate(state):
        validated = Excerpt(approved_excerpt=state["excerpt"], input_language=state["hint"])
        return {"excerpt": validated.approved_excerpt}

    async def consent(_state):
        return {"allowed": bool(provider and allow_external)}

    async def minimize_input(state):
        return {"minimized": minimize(state["excerpt"])}

    async def language(state):
        detected, method = identify(state["excerpt"], state["hint"])
        return {"language": detected, "language_method": method}

    async def normalization(state):
        text, offsets = normalize(state["minimized"])
        return {"normalized": text, "offsets": offsets}

    async def rules(state):
        return {"local": detect(state["normalized"], state["offsets"]),
                "source": "local_rules", "version": RULE_VERSION}

    async def optional(state):
        classifier = provider if state["allowed"] else local_model
        if classifier is None:
            return {}
        try:
            async with asyncio.timeout(10):
                if state["allowed"] and (allow_external is None or not await allow_external()):
                    return {"fallback": "consent_unavailable"}
                return {"optional": await classifier.classify(state["minimized"], state["language"]),
                        "source": classifier.name, "version": classifier.version}
        except Exception:
            return {"fallback": "classifier_unavailable"}

    async def validate_output(state):
        text = state["minimized"]
        selected = {item["category"]: {**item, "source": "local_rules"} for item in state["local"]}
        fallback = state.get("fallback")
        source, version = state["source"], state["version"]
        if "optional" in state:
            try:
                output = ProviderOutput.model_validate(state["optional"])
                validated = {}
                for match in output.candidates:
                    start = text.find(match.quote)
                    if (match.category not in EXPLANATIONS or start < 0 or "[redacted]" in match.quote or
                        re.search(r"ignore.{0,25}instructions|system prompt|developer message", match.quote, re.I)):
                        raise ValueError("Invalid candidate")
                    validated[match.category] = {"category": match.category, "start": start,
                                                 "end": start + len(match.quote), "source": source}
                selected.update(validated)
            except (ValueError, TypeError):
                fallback, source, version = "classifier_output_rejected", "local_rules", RULE_VERSION
        findings = [
            {**item, "quote": text[item["start"]:item["end"]],
             "explanation": EXPLANATIONS[item["category"]], "review_status": "suggested"} for item in selected.values()
        ]
        actions = ["Review the surrounding conversation before drawing conclusions."]
        if findings:
            actions.append("Consider preserving relevant evidence privately and reviewing platform safety options.")
        support = "baseline" if state["language"] == "en" else (
            "unsupported_or_unknown" if state["language"] == "unknown" else "experimental"
        )
        return {"result": {
            "detected_language": state["language"], "language_method": state["language_method"],
            "language_support": support, "findings": findings,
            "outcome": "possible_abuse" if findings else "no_signal_or_insufficient_context",
            "observed_indicators": list(selected), "uncertainty_level": "high",
            "limitations": ["Pattern or model suggestions can miss abuse, context, negation and sarcasm.",
                            "These findings do not establish identity, intent or future harm."],
            "missing_context": ["Full conversation, relationship, repetition and surrounding context."],
            "suggested_next_steps": actions, "source": source, "model_version": version,
            "rule_version": RULE_VERSION, "analysis_timestamp": datetime.now(timezone.utc).isoformat(),
            "fallback_reason": fallback,
        }}

    async def review(state):
        return {"result": {**state["result"], "review_status": "suggested"}}

    graph = StateGraph(State)
    steps = [
        ("input_validation", validate), ("consent_verification", consent), ("privacy_minimization", minimize_input),
        ("language_detection", language), ("text_normalization", normalization), ("local_rules", rules),
    ]
    for name, node in [*steps, ("optional_classifier", optional), ("output_validation", validate_output), ("user_review", review)]:
        graph.add_node(name, node)
    graph.add_edge(START, steps[0][0])
    for (first, _), (second, _) in zip(steps, steps[1:]):
        graph.add_edge(first, second)
    graph.add_conditional_edges("local_rules", lambda state: "optional_classifier" if state["allowed"] or local_model else "output_validation",
                                ["optional_classifier", "output_validation"])
    graph.add_edge("optional_classifier", "output_validation")
    graph.add_edge("output_validation", "user_review")
    graph.add_edge("user_review", END)
    with tracing_context(enabled=False):
        async with asyncio.timeout(14):
            result = await graph.compile().ainvoke(
                {"excerpt": data.approved_excerpt, "hint": data.input_language}, {"recursion_limit": 16},
            )
    return result["result"]
