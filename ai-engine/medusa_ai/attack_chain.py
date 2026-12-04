"""Bounded, deterministic relationship analysis over an explicitly authorized case."""

import asyncio
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from hashlib import sha256
from itertools import combinations
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

VERSION = "attack-chain-rules-1.0"
WORKFLOW_VERSION = "attack-chain-1"
MAX_INCIDENTS = 200
MAX_EDGES = 400
LIMITATION = "This is an association between records. It does not establish identity or causation."
UNWANTED = {"unwanted_contact", "harassment", "stalking"}
IDENTITY = {"impersonation", "identity_misuse"}
DISCLOSURE = {"doxxing", "private_information_exposure"}
THREATS = {"threats", "threat"}
PRESSURE = {"blackmail", "coercion", "extortion"}
ABUSE = UNWANTED | IDENTITY | DISCLOSURE | THREATS | PRESSURE | {
    "cyberbullying", "sexual_harassment", "identity_based_abuse", "stalking_indicators", "grooming_indicators",
}


@dataclass(frozen=True)
class Incident:
    id: str
    case_id: str
    owner: str
    kind: str
    occurred_at: datetime | None
    channel: str = ""
    identifiers: dict[str, str] = field(default_factory=dict)  # scoped digest -> record ID
    evidence_ids: tuple[str, ...] = ()
    reviewed: dict[str, str] = field(default_factory=dict)  # category -> analysis run ID

    @property
    def categories(self):
        return {self.kind, *self.reviewed} & ABUSE


@dataclass(frozen=True)
class Snapshot:
    case_id: str
    owner: str
    incidents: tuple[Incident, ...]
    existing_pairs: frozenset[tuple[str, str]] = frozenset()


def pair_key(first: str, second: str) -> tuple[str, str]:
    return tuple(sorted((first, second)))


class State(TypedDict, total=False):
    snapshot: Snapshot
    incidents: list[Incident]
    candidates: list[tuple[Incident, Incident]]
    relationships: list[dict]
    concerns: list[dict]
    limited: bool
    result: dict


def relate(first: Incident, second: Incident) -> dict | None:
    shared_ids = set(first.identifiers) & set(second.identifiers)
    shared_evidence = set(first.evidence_ids) & set(second.evidence_ids)
    shared_categories = first.categories & second.categories
    same_channel = bool(first.channel and first.channel == second.channel)
    gap = abs(first.occurred_at - second.occurred_at) if first.occurred_at and second.occurred_at else None
    same_week = gap is not None and gap <= timedelta(days=7)
    within_day = gap is not None and gap <= timedelta(days=1)
    cues = []
    if shared_ids:
        cues.append(("shared_identifier", "Both incidents reference the same user-supplied identifier. Handles and accounts can be reused or misreported."))
    if shared_evidence:
        cues.append(("shared_evidence", "Both incidents reference the same evidence metadata record."))
    if same_channel and same_week and gap and first.categories & UNWANTED and second.categories & (THREATS | PRESSURE | DISCLOSURE):
        cues.append(("observed_change", "A later record on the same reported channel describes a different concern. The records may involve different people."))
    if same_channel and same_week and first.categories & UNWANTED and second.categories & UNWANTED:
        cues.append(("repeated_unwanted_contact", "Two records describe unwanted contact on the same reported channel within seven days."))
    if first.categories & IDENTITY and second.categories & IDENTITY and within_day:
        cues.append(("identity_misuse", "Both incidents record possible identity misuse within one day. The records do not establish who controlled an account."))
    if shared_categories and same_week:
        cues.append(("similar_category", "The records share an abuse category within seven days. Category similarity is weak context."))
    if within_day and same_channel and first.categories and second.categories:
        cues.append(("temporal_proximity", "These records are within one day on the same reported channel. Timing and channel alone are weak context."))
    if not cues:
        return None
    entities = sorted({incident.identifiers[key] for key in shared_ids for incident in (first, second)})
    return {
        "source_incident_id": first.id, "target_incident_id": second.id,
        "relationship_type": cues[0][0], "explanation": " ".join(reason for _, reason in cues),
        "supporting_records": {"incident_ids": [first.id, second.id], "entity_ids": entities,
                               "evidence_ids": sorted(shared_evidence),
                               "analysis_ids": sorted(set(first.reviewed.values()) | set(second.reviewed.values())),
                               "rule_cues": [code for code, _ in cues]},
        "limitations": LIMITATION,
    }


def observed(incidents: list[Incident]) -> list[dict]:
    results = []

    def record(code, title, description, rows, suggestion):
        ids = sorted(row.id for row in rows)
        fingerprint = sha256(("|".join([code, *ids])).encode()).hexdigest()[:24]
        results.append({
            "id": fingerprint, "type": code, "title": title, "description": description,
            "incident_ids": ids,
            "analysis_ids": sorted({run for row in rows for run in row.reviewed.values()}),
            "evidence_ids": sorted({evidence_id for row in rows for evidence_id in row.evidence_ids}),
            "suggestion": suggestion,
            "limitations": "Based on the records available. Missing indicators do not establish safety.",
            "review_status": "suggested", "alert_status": "unreviewed",
        })

    for types, code, title, description in [
        (THREATS, "recorded_threats", "Recorded threats", "One or more records describe possible threats."),
        (PRESSURE, "recorded_pressure", "Recorded pressure", "One or more records describe possible blackmail or coercion."),
        (DISCLOSURE, "reported_exposure", "Reported private information exposure", "One or more records describe possible exposure of private information."),
    ]:
        rows = [row for row in incidents if row.categories & types]
        if rows:
            record(code, title, description, rows, "Review the supporting records and consider preserving relevant evidence privately.")

    contact = [row for row in incidents if row.categories & UNWANTED]
    channels = {row.channel for row in contact if row.channel}
    if len(channels) >= 2:
        record("cross_channel_contact", "Unwanted contact across recorded channels",
               "Unwanted contact appears on more than one reported channel. This does not establish a shared sender.",
               [row for row in contact if row.channel], "Review your account privacy and blocking options if useful.")
    dated = [row for row in contact if row.occurred_at is not None]
    if len(dated) >= 3:
        latest = max(row.occurred_at for row in dated)
        cut, start = latest - timedelta(days=7), latest - timedelta(days=14)
        recent = [row for row in dated if row.occurred_at > cut]
        prior = [row for row in dated if start < row.occurred_at <= cut]
        if prior and len(recent) > len(prior):
            record("increasing_recorded_contact", "Increase in recorded contact",
                   f"{len(recent)} recorded incidents in the later seven-day window compared with {len(prior)} in the prior window. Recording practices can affect these counts.",
                   recent + prior, "Review the recorded timeline and note gaps in the available dates.")
    return results


async def attack_chain(loader, *, owner: str, case_id: str) -> dict:
    async def load(_state):
        return {"snapshot": await loader()}

    async def validate(state):
        snapshot = state["snapshot"]
        if snapshot.owner != owner or snapshot.case_id != case_id or any(
            row.owner != owner or row.case_id != case_id for row in snapshot.incidents
        ):
            raise PermissionError("Case scope mismatch")
        if len(snapshot.incidents) > MAX_INCIDENTS:
            raise ValueError("The case exceeds the supported incident count.")
        ids = {row.id for row in snapshot.incidents}
        if len(ids) != len(snapshot.incidents):
            raise ValueError("Duplicate incident references.")
        return {}

    async def extract(state):
        return {"incidents": sorted(state["snapshot"].incidents, key=lambda row: (
            row.occurred_at is None, row.occurred_at.timestamp() if row.occurred_at else 0, row.id,
        ))}

    async def candidates(state):
        excluded = state["snapshot"].existing_pairs
        return {"candidates": [(a, b) for a, b in combinations(state["incidents"], 2) if pair_key(a.id, b.id) not in excluded]}

    async def rules(state):
        edges = [edge for a, b in state["candidates"] if (edge := relate(a, b))]
        return {"relationships": edges[:MAX_EDGES], "limited": len(edges) > MAX_EDGES}

    async def support(state):
        rows = {row.id: row for row in state["incidents"]}
        for edge in state["relationships"]:
            refs = edge["supporting_records"]
            incidents = [rows[id_] for id_ in refs["incident_ids"]]
            for field, values in (
                ("entity_ids", {value for row in incidents for value in row.identifiers.values()}),
                ("evidence_ids", {value for row in incidents for value in row.evidence_ids}),
                ("analysis_ids", {value for row in incidents for value in row.reviewed.values()}),
            ):
                if not set(refs[field]) <= values:
                    raise ValueError("Unsupported relationship reference")
        return {}

    async def concerns(state):
        return {"concerns": observed(state["incidents"])}

    async def output(state):
        return {"result": {"relationships": state.get("relationships", []), "concerns": state["concerns"],
                           "limited": state.get("limited", False), "rule_version": VERSION,
                           "workflow_version": WORKFLOW_VERSION, "review_status": "suggested"}}

    graph = StateGraph(State)
    nodes = {
        "load_authorized_case": load, "validate_ownership": validate, "extract_indicators": extract,
        "generate_candidates": candidates, "apply_rules": rules, "validate_support": support,
        "observed_concerns": concerns, "structured_suggestions": output, "user_review": lambda _: {},
    }
    for name, node in nodes.items():
        graph.add_node(name, node)
    graph.add_edge(START, "load_authorized_case")
    graph.add_edge("load_authorized_case", "validate_ownership")
    graph.add_edge("validate_ownership", "extract_indicators")
    graph.add_conditional_edges("extract_indicators", lambda state: "generate_candidates" if len(state["incidents"]) > 1
                                else "observed_concerns", ["generate_candidates", "observed_concerns"])
    for first, second in zip(list(nodes)[3:], list(nodes)[4:]):
        graph.add_edge(first, second)
    graph.add_edge("user_review", END)
    with tracing_context(enabled=False):
        async with asyncio.timeout(10):
            state = await graph.compile().ainvoke({}, {"recursion_limit": 15})
    return state["result"]
