"""Write privacy-preserving rows to `audit_events`.

An audit row says that an account did a kind of thing to a kind of record, and whether it
worked. It never holds text the user wrote, evidence, email addresses, tokens, passwords,
IP addresses or device names. Metadata is limited to the allowlisted keys below, each with
a bounded value; anything else is dropped and only the number of dropped fields is kept.
"""

import re
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditEvent

EVENTS = frozenset({
    "auth.registered", "auth.login", "auth.login_failed", "auth.logout", "auth.session_revoked",
    "account.deleted",
    "case.deleted", "incident.deleted", "evidence.deleted",
    "report.exported", "report.deleted",
    "consent.granted", "consent.revoked",
    "trusted_contact.added", "trusted_contact.removed",
    "integration.external_ai_enabled", "integration.external_ai_disabled", "integration.metadata_sync_disabled",
    "ai.external_analysis_requested",
})
RESOURCES = frozenset({
    "user", "auth_session", "case", "incident", "evidence", "report", "consent_receipt",
    "trusted_contact", "integration", "ai_analysis_run",
})
OUTCOMES = frozenset({"success", "denied", "error"})

# Values that may be stored per key: a set of allowed strings, `bool`, or an int range.
METADATA: dict[str, Any] = {
    "scope": {"local_storage", "metadata_sync", "ai_text_analysis", "ai_image_screening",
              "trusted_circle_share", "emergency_sms_location"},
    "provider": {"local_rules", "openai"},
    "reason": {"bad_credentials", "unknown_account"},
    "all_cases": bool,
    "current_session": bool,
    "count": range(0, 100_001),
}
# Keys that are never stored, even if a future allowlist entry is added by mistake.
SENSITIVE = re.compile(r"pass|token|secret|key|email|mail|phone|address|ip|name|text|excerpt|note|body|content|"
                       r"title|message|device|cookie|session_id|hash|digest|url|location", re.I)


def redact(metadata: dict[str, Any] | None) -> dict[str, Any]:
    """Keep only allowlisted, well-formed metadata. Never raises on bad input."""
    kept: dict[str, Any] = {}
    dropped = 0
    for key, value in (metadata or {}).items():
        rule = METADATA.get(key) if isinstance(key, str) else None
        safe = (
            rule is not None and not SENSITIVE.search(key)
            and (
                (rule is bool and isinstance(value, bool))
                or (isinstance(rule, range) and type(value) is int and value in rule)
                or (isinstance(rule, set) and isinstance(value, str) and value in rule)
            )
        )
        if safe:
            kept[key] = value
        else:
            dropped += 1
    if dropped:
        kept["redacted_fields"] = dropped
    return kept


async def record(db: AsyncSession, actor: UUID | None, event_type: str, *, resource_type: str | None = None,
                 resource_id: UUID | None = None, outcome: str = "success", **metadata: Any) -> None:
    """Insert an audit row in the caller's transaction, so it commits or rolls back with the action.

    The row must belong to the account set in the RLS context (or have no actor). The insert has
    no RETURNING clause: the app role may write an actor-less row but, by design, cannot read it.
    """
    if event_type not in EVENTS or outcome not in OUTCOMES or (resource_type and resource_type not in RESOURCES):
        raise ValueError("Unregistered audit event")
    # A Core insert with a client-side id: otherwise SQLAlchemy adds RETURNING to fetch the key.
    await db.execute(insert(AuditEvent.__table__).values(
        id=uuid4(), actor_user_id=actor, event_type=event_type, resource_type=resource_type,
        resource_id=resource_id, outcome=outcome, metadata_json=redact(metadata),
    ))
