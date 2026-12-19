"""Bounded, reviewable image and communication experiments."""

import asyncio
from difflib import SequenceMatcher
import re
import unicodedata

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context
from typing_extensions import TypedDict

from .rules import detect
from .text import minimize, normalize


PROFILE_LABELS = {
    "similar_handle": "The supplied account names are similar.",
    "profile_difference": "The supplied display names or descriptions differ.",
    "copied_image_report": "You reported that the profile copied an image.",
    "identity_misuse_report": "You reported possible identity misuse.",
    "repeated_contact_report": "You reported repeated suspicious contact.",
    "payment_or_private_request": "The supplied text mentions a payment or private-information request.",
    "similar_image": "The two selected files are identical or have similar image layouts.",
}
CONVERSATION_LABELS = {
    "pressure_after_refusal": "A later request occurred after a refusal from another participant.",
    "private_photo_request": "A message requests a private image.",
    "secrecy_request": "A message requests secrecy.",
    "isolation_cue": "A message discourages contact with trusted support.",
    "emotional_pressure": "A message uses an emotional appeal to press for compliance.",
    "threat_or_blackmail": "Existing harassment rules found possible threats or blackmail.",
}
IMAGE_LABELS = {
    "model_manipulation_signal": "The face-image model consistently favored its manipulation class on the original and mirrored views. This is a possible deepfake signal, not proof of editing.",
    "model_lower_signal": "The face-image model consistently favored its reference class on the original and mirrored views. This does not verify that the image is real or unedited.",
    "model_inconclusive": "The model signal was weak or changed between the original and mirrored views. MEDUSA cannot draw a conclusion from this scan.",
}
LABELS = {"profile_assessment": PROFILE_LABELS, "conversation_patterns": CONVERSATION_LABELS,
          "image_screening": IMAGE_LABELS}

PATTERNS = {
    "private_photo_request": r"send (?:me )?(?:a |your )?(?:private|intimate) (?:photo|picture)|පුද්ගලික ඡායාරූපයක් එවන්න|தனிப்பட்ட புகைப்படத்தை அனுப்பு|private photo ekak ewanna|private photo anuppu",
    "secrecy_request": r"keep (?:this|it) (?:a secret|between us)|don.t tell anyone|කාටවත් කියන්න එපා|யாரிடமும் சொல்லாதே|kaatawath kiyanna epa|yaar kitayum sollathe",
    "isolation_cue": r"(?:stop|don.t) talk(?:ing)? to (?:your )?(?:friends|family)|පවුලේ අය එක්ක කතා කරන්න එපා|குடும்பத்துடன் பேசாதே|gedara ayata kiyanna epa|veetla pesa vendam",
    "emotional_pressure": r"if you (?:really )?(?:loved|love|cared about) me|මට ආදරේ නම්|என்னை நேசித்தால்|mata adare nam|enna love panna",
}
REFUSAL = re.compile(r"\b(?:no|stop|i won.t|leave me alone)\b|එපා|வேண்டாம்|\b(?:epa|vendam)\b")
REQUEST = re.compile(r"\b(?:send it|do it|send me|give me|just send|please send)\b|එවන්න|அனுப்பு|\b(?:ewanna|anuppu)\b")


def normalized(value):
    return unicodedata.normalize("NFKC", value).casefold().strip().removeprefix("@")


def profile(data):
    findings = []
    first, second = (normalized(data.get(key, "")) for key in ("username", "reference_username"))
    if first and second and SequenceMatcher(None, first, second, autojunk=False).ratio() >= .8:
        findings.append("similar_handle")
    for current, reference in (("display_name", "reference_display_name"), ("description", "reference_description")):
        if data.get(current) and data.get(reference) and normalized(minimize(data[current])) != normalized(minimize(data[reference])):
            findings.append("profile_difference")
            break
    for field, finding in (("reports_copied_image", "copied_image_report"), ("reports_impersonation", "identity_misuse_report"),
                           ("reports_repeated_contact", "repeated_contact_report"), ("similar_image", "similar_image")):
        if data.get(field):
            findings.append(finding)
    message = normalized(minimize(data.get("request_text", "")))
    if re.search(r"\b(?:send|give|share|enter|pay)\b.{0,60}\b(?:money|password|otp|one.time code|card details|bank details)\b", message):
        findings.append("payment_or_private_request")
    return [{"category": name, "messages": []} for name in findings]


def conversation(data):
    hits = {}
    refusals = {}
    for index, row in enumerate(data["messages"], 1):
        message = normalized(minimize(row["text"]))
        speaker = row["speaker"]
        if REFUSAL.search(message):
            refusals[speaker] = index
        elif REQUEST.search(message):
            earlier = refusals.get("B" if speaker == "A" else "A")
            if earlier and index - earlier <= 8:
                hits.setdefault("pressure_after_refusal", [earlier, index])
        for name, pattern in PATTERNS.items():
            if re.search(pattern, message):
                hits.setdefault(name, [index])
        norm, offsets = normalize(message)
        if any(item["category"] in {"threats", "blackmail", "coercion"} for item in detect(norm, offsets)):
            hits.setdefault("threat_or_blackmail", [index])
    return [{"category": name, "messages": refs} for name, refs in hits.items()]


class State(TypedDict, total=False):
    data: dict
    findings: list


async def analyze_advanced(workflow, data, *, image_inference=None):
    async def analyze(state):
        if workflow == "image_screening":
            return {"findings": await image_inference(state["data"])}
        run = profile if workflow == "profile_assessment" else conversation
        return {"findings": run(state["data"])}

    async def validate(state):
        rows = state["findings"]
        message_count = len(data.get("messages", ()))
        if len(rows) > len(LABELS[workflow]) or any(
            row["category"] not in LABELS[workflow] or
            any(not 1 <= number <= message_count for number in row["messages"]) for row in rows
        ):
            raise ValueError("Invalid finding output")
        return {}

    graph = StateGraph(State)
    graph.add_node("analyze_input", analyze)
    graph.add_node("validate_indicators", validate)
    graph.add_edge(START, "analyze_input")
    graph.add_edge("analyze_input", "validate_indicators")
    graph.add_edge("validate_indicators", END)
    with tracing_context(enabled=False):
        async with asyncio.timeout(20):
            return (await graph.compile().ainvoke({"data": data}, {"recursion_limit": 6}))["findings"]
