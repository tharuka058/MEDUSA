"""Deterministic LangGraph preparation of a factual, user-reviewed dossier."""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
import json
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from .text import fingerprint, minimize

TEMPLATES = {
    "social_harassment": ("Social media harassment", "Describe the interaction and its context in your own words."),
    "impersonation": ("Fake profile or impersonation", "Describe what made the profile appear misleading and which facts you observed yourself."),
    "threats": ("Threatening messages", "Describe what was received and distinguish direct observations from interpretations."),
    "blackmail": ("Blackmail or coercion", "Describe the reported demand and timing in your own words."),
    "private_disclosure": ("Sharing private information without consent", "Describe the disclosure without repeating the private information itself."),
    "general": ("General cyber harassment", "Describe what happened and what help you are requesting."),
}
LIMITATIONS = (
    "This dossier contains user-supplied records and review decisions. "
    "Dates may be incomplete or reflect device clocks. SHA-256 supports comparison of bytes; "
    "it does not establish authenticity, legal admissibility, or an independently verified chain of custody."
)
VISIBLE_FIELDS = {
    "incidents": ("id", "title", "type", "occurred_at", "timestamp_source"),
    "evidence": ("id", "code", "sha256", "captured_at", "modality"),
    "findings": ("id", "incident_id", "categories"),
    "relationships": ("id", "source_incident_id", "target_incident_id", "type", "reviewed_at"),
}


class State(TypedDict, total=False):
    source: dict
    visible: dict
    draft: dict


def digest(draft: dict) -> str:
    return fingerprint(json.dumps(
        {key: value for key, value in draft.items() if key != "generated_at"},
        sort_keys=True, ensure_ascii=False, separators=(",", ":"),
    ))


async def prepare_dossier(loader: Callable[[], Awaitable[dict]], *, owner: str, case_id: str) -> dict:
    async def load(_state):
        return {"source": await loader()}

    async def validate(state):
        source = state["source"]
        if source["owner"] != owner or source["case_id"] != case_id:
            raise PermissionError("Case scope mismatch.")
        if len(source["incidents"]) > 50 or len(source["evidence"]) > 50:
            raise ValueError("Too many report selections.")
        for key in ("incidents", "evidence", "findings", "relationships"):
            if any(row["case_id"] != case_id or row["owner"] != owner for row in source[key]):
                raise PermissionError("Report reference outside case.")
        return {}

    async def minimize_text(state):
        source = state["source"]
        visible = {key: [{field: row[field] for field in fields} for row in source[key]]
                   for key, fields in VISIBLE_FIELDS.items()}
        # Only user-authorized captions are included. Excerpts, notes, handles and relationship descriptions are excluded.
        visible["case_summary"] = minimize(source["case_title"]) if source["include_titles"] else "Selected case records"
        for row in visible["incidents"]:
            row["title"] = minimize(row["title"]) if source["include_titles"] else None
        return {"visible": visible}

    async def chronology(state):
        visible = dict(state["visible"])
        visible["incidents"] = sorted(visible["incidents"], key=lambda row: (
            row["occurred_at"] is None, row["occurred_at"] or "", row["id"],
        ))
        return {"visible": visible}

    async def generate(state):
        title, prompt = TEMPLATES[state["source"]["template"]]
        return {"draft": {
            **state["visible"], "template": state["source"]["template"], "title": title,
            "statement_prompt": prompt, "limitations": LIMITATIONS, "format_version": "dossier-v1",
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }}

    async def check(state):
        source, draft = state["source"], state["draft"]
        ids = {row["id"] for row in source["incidents"]}
        for key in ("incidents", "evidence", "findings", "relationships"):
            originals = {row["id"]: row for row in source[key]}
            for row in draft[key]:
                origin = originals[row["id"]]
                for field in row.keys() - {"title"}:
                    if row[field] != origin[field]:
                        raise ValueError("Unverified report fact.")
        if any(row["incident_id"] not in ids for row in draft["findings"]) or any(
            row["source_incident_id"] not in ids or row["target_incident_id"] not in ids for row in draft["relationships"]
        ):
            raise ValueError("Report reference outside selection.")
        return {}

    async def user_review_boundary(_state):
        return {}

    graph = StateGraph(State)
    nodes = {
        "load_authorized_case": load, "validate_selections": validate, "minimize": minimize_text,
        "chronology": chronology, "structured_report": generate, "factual_validation": check,
        "user_review": user_review_boundary,
    }
    for name, node in nodes.items():
        graph.add_node(name, node)
    names = list(nodes)
    graph.add_edge(START, names[0])
    for first, second in zip(names, names[1:]):
        graph.add_edge(first, second)
    graph.add_edge(names[-1], END)
    with tracing_context(enabled=False):
        async with asyncio.timeout(10):
            return (await graph.compile().ainvoke({}, {"recursion_limit": 12}))["draft"]
