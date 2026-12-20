"""Owner-scoped case snapshots and graph persistence."""

from collections import defaultdict
from hashlib import sha256
import re
import unicodedata
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from medusa_ai.attack_chain import MAX_INCIDENTS, Snapshot, Incident as Indicator, pair_key
from medusa_ai.rules import EXPLANATIONS
from medusa_ai.advanced import LABELS

from app.core.errors import ApiError
from app.models import AIAnalysisRun, Case, DigitalEntity, EvidenceMetadata, Incident, IncidentEvidenceLink, IncidentRelationship
from app.repositories.core import owned_cases, owned_incidents, require_owned
from app.services.core import get_incident


def scoped(model, owner, case_id):
    return select(model).where(model.owner_user_id == owner, model.case_id == case_id)


async def case_lock(db, owner, case_id):
    return await require_owned(db, owned_cases(owner).where(Case.id == case_id).with_for_update())


async def bounded(db, query, limit):
    items = (await db.scalars(query.limit(limit + 1))).all()
    if len(items) > limit:
        raise ApiError(413, "PAYLOAD_TOO_LARGE", "This case exceeds the current graph size limit.")
    return items


async def records(db, owner, case_id, *, lock=False):
    incidents = owned_incidents(owner, case_id).order_by(Incident.id)
    if lock:
        incidents = incidents.with_for_update(read=True)
    incident_rows = await bounded(db, incidents, MAX_INCIDENTS)
    entity_rows = await bounded(db, scoped(DigitalEntity, owner, case_id).order_by(DigitalEntity.id), 1000)
    evidence_rows = await bounded(db, scoped(EvidenceMetadata, owner, case_id).order_by(EvidenceMetadata.id), 1000)
    links = await bounded(db, scoped(IncidentEvidenceLink, owner, case_id), 2000)
    runs = await bounded(db, scoped(AIAnalysisRun, owner, case_id).where(
        AIAnalysisRun.workflow_name.in_(("harassment_detection", *LABELS)), AIAnalysisRun.status == "completed",
        AIAnalysisRun.incident_id.is_not(None),
    ).order_by(AIAnalysisRun.created_at, AIAnalysisRun.id), 1000)
    relationships = await bounded(db, scoped(IncidentRelationship, owner, case_id).order_by(
        IncidentRelationship.created_at, IncidentRelationship.id,
    ), 1500)
    return incident_rows, entity_rows, evidence_rows, links, runs, relationships


def confirmed_categories(run):
    if run.review_json.get("status") != "reviewed":
        return []
    categories = []
    for decision in run.review_json.get("decisions", []):
        label = {"accepted": "category", "edited": "replacement_category"}.get(decision.get("status"))
        if label and decision.get(label) in LABELS.get(run.workflow_name, EXPLANATIONS):
            categories.append(decision[label])
    return list(dict.fromkeys(categories))


def evidence_by_incident(links):
    grouped = defaultdict(list)
    for link in links:
        grouped[link.incident_id].append(str(link.evidence_id))
    return grouped


def make_snapshot(rows, owner, case_id):
    incidents, entities, _, links, runs, edges = rows
    identifiers, reviewed = defaultdict(dict), defaultdict(dict)
    for entity in entities:
        if entity.incident_id and entity.source_type == "user_confirmed":
            identifiers[entity.incident_id][entity.identifier_hash] = str(entity.id)
    for run in runs:
        if run.workflow_name != "harassment_detection":
            continue
        for category in confirmed_categories(run):
            reviewed[run.incident_id][category] = str(run.id)
    evidence = evidence_by_incident(links)
    return Snapshot(
        case_id=str(case_id), owner=str(owner),
        incidents=tuple(Indicator(
            id=str(row.id), case_id=str(row.case_id), owner=str(row.owner_user_id),
            kind=row.incident_type, occurred_at=row.occurred_at, channel=(row.platform or "").strip().casefold(),
            identifiers=identifiers[row.id], evidence_ids=tuple(sorted(set(evidence[row.id]))), reviewed=reviewed[row.id],
        ) for row in incidents),
        existing_pairs=frozenset(pair_key(str(edge.source_incident_id), str(edge.target_incident_id)) for edge in edges),
    )


def pair_digest(first, second):
    return ":".join(pair_key(str(first), str(second)))


def normalize_identifier(kind, value, namespace):
    value = unicodedata.normalize("NFKC", value).strip()
    if any(unicodedata.category(char).startswith("C") for char in value):
        raise ApiError(400, "VALIDATION_ERROR", "Use a plain identifier without hidden characters.")
    if kind in {"handle", "account_id"}:
        if not namespace:
            raise ApiError(400, "VALIDATION_ERROR", "Specify the reported platform for this identifier.")
        if kind == "handle":
            value = value.removeprefix("@").casefold()
        if not value or any(char.isspace() for char in value):
            raise ApiError(400, "VALIDATION_ERROR", "Enter a valid account identifier.")
    elif kind == "phone":
        value = re.sub(r"[ ().-]", "", value)
        if not re.fullmatch(r"\+?\d{7,15}", value, flags=re.ASCII):
            raise ApiError(400, "VALIDATION_ERROR", "Enter a phone number with its country code if known.")
        namespace = ""
    elif kind == "email":
        value = value.casefold()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ApiError(400, "VALIDATION_ERROR", "Enter a valid email identifier.")
        namespace = ""
    elif kind == "url":
        try:
            parts = urlsplit(value)
            if (parts.scheme not in {"https", "http"} or not parts.hostname or parts.username or parts.password
                or parts.query or parts.fragment):
                raise ValueError()
            port = f":{parts.port}" if parts.port else ""
            value = f"{parts.scheme}://{parts.hostname.casefold()}{port}{parts.path or '/'}"
        except ValueError:
            raise ApiError(400, "VALIDATION_ERROR", "Enter an HTTP URL without credentials, query, or fragment.") from None
        namespace = ""
    return value, namespace


async def create_entity(db, owner, case_id, data):
    incident = await get_incident(db, owner, case_id, data.incident_id)
    channel = (data.platform or incident.platform or "").strip().casefold()
    value, namespace = normalize_identifier(data.entity_type, data.identifier, channel)
    digest = sha256(f"{case_id}\x00{data.entity_type}\x00{namespace}\x00{value}".encode()).hexdigest()
    await db.execute(insert(DigitalEntity).values(
        case_id=case_id, owner_user_id=owner, incident_id=incident.id, entity_type=data.entity_type,
        identifier_hash=digest, display_label=f"Reported {data.entity_type.replace('_', ' ')}",
        platform=namespace or None, source_type="user_confirmed",
    ).on_conflict_do_nothing(index_elements=["incident_id", "identifier_hash"]))
    return await require_owned(db, scoped(DigitalEntity, owner, case_id).where(
        DigitalEntity.incident_id == incident.id, DigitalEntity.identifier_hash == digest,
    ))


def entity_view(entity):
    return {key: getattr(entity, key) for key in ("id", "incident_id", "entity_type", "display_label", "platform")}


def relationship_view(edge, valid_refs=None):
    support = edge.supporting_records
    if valid_refs is not None:
        support = {
            field: [ref for ref in values if field not in valid_refs or ref in valid_refs[field]]
            for field, values in support.items()
        }
    return {**{key: getattr(edge, key) for key in (
        "id", "source_incident_id", "target_incident_id", "relationship_type", "provenance_source",
        "confirmation_state", "explanation", "rule_version", "workflow_version", "created_at", "reviewed_at",
    )}, "supporting_records": support, "stale_support": support != edge.supporting_records,
            "limitations": "A relationship does not establish identity or causation."}


def graph_view(case, rows):
    incidents, entities, evidence, links, runs, edges = rows
    evidence_ids = evidence_by_incident(links)
    observed_findings = defaultdict(list)
    for run in runs:
        observed_findings[run.incident_id].extend({"run_id": run.id, "category": category}
                                                 for category in confirmed_categories(run))
    refs = {
        "incident_ids": {str(row.id) for row in incidents}, "entity_ids": {str(row.id) for row in entities},
        "evidence_ids": {str(row.id) for row in evidence}, "analysis_ids": {str(run.id) for run in runs},
    }
    concerns = valid_concerns(case.chain_snapshot, refs)
    return {
        "incidents": [{**{key: getattr(row, key) for key in ("id", "title", "incident_type", "occurred_at", "created_at", "platform")},
                       "evidence_ids": sorted(evidence_ids[row.id]),
                       "reviewed_findings": observed_findings[row.id]} for row in incidents],
        "entities": [entity_view(entity) for entity in entities],
        "evidence": [{key: getattr(row, key) for key in ("id", "evidence_code", "modality")} for row in evidence],
        "relationships": [relationship_view(edge, refs) for edge in edges if edge.removed_at is None],
        "analysis": {key: value for key, value in case.chain_snapshot.items() if key != "concerns"},
        "concerns": concerns,
    }


def valid_concerns(snapshot, refs):
    return [{**entry, **{field: [value for value in entry.get(field, []) if value in refs[field]]
                        for field in ("evidence_ids", "analysis_ids")}}
            for entry in snapshot.get("concerns", []) if set(entry["incident_ids"]) <= refs["incident_ids"]]
