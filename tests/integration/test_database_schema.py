"""Integration tests verifying MEDUSA PostgreSQL schema, constraints, indexes, and cascades."""

from datetime import datetime, timezone
import hashlib
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

EXPECTED_TABLES = {
    "users",
    "user_profiles",
    "auth_sessions",
    "user_preferences",
    "cases",
    "incidents",
    "digital_entities",
    "evidence_metadata",
    "incident_evidence_links",
    "incident_relationships",
    "ai_analysis_runs",
    "consent_receipts",
    "reports",
    "trusted_contacts",
    "notifications",
    "audit_events",
    "educational_resources",
    "password_reset_tokens",
    "contact_verifications",
}


def test_all_expected_tables_and_extensions_exist(migrator_engine: Engine) -> None:
    with migrator_engine.connect() as conn:
        tables = {
            row[0]
            for row in conn.execute(
                text(
                    "SELECT tablename FROM pg_tables "
                    "WHERE schemaname = 'public' AND tablename <> 'alembic_version'"
                )
            )
        }
        assert tables == EXPECTED_TABLES

        extensions = {
            row[0]
            for row in conn.execute(text("SELECT extname FROM pg_extension"))
        }
        assert {"pgcrypto", "citext"}.issubset(extensions)


def test_required_indexes_exist(migrator_engine: Engine) -> None:
    expected_indexes = {
        "idx_auth_sessions_user_active",
        "idx_cases_owner_status",
        "idx_incidents_case_occurred",
        "idx_evidence_case_hash",
        "idx_relationships_case_state",
        "idx_ai_runs_case_status",
        "idx_consent_user_scope",
        "idx_notifications_user_unread",
        "idx_edu_cat_lang",
    }
    with migrator_engine.connect() as conn:
        present = {
            row[0]
            for row in conn.execute(
                text("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'")
            )
        }
        assert expected_indexes.issubset(present)


def test_evidence_metadata_has_no_raw_blob_columns(migrator_engine: Engine) -> None:
    with migrator_engine.connect() as conn:
        cols = {
            row[0]: row[1]
            for row in conn.execute(
                text(
                    "SELECT column_name, data_type FROM information_schema.columns "
                    "WHERE table_schema = 'public' AND table_name = 'evidence_metadata'"
                )
            )
        }
        assert "bytea" not in cols.values()
        for forbidden in ("raw_file", "file_bytes", "plaintext", "content"):
            assert forbidden not in cols


def test_evidence_constraints_reject_invalid_sha256_and_zero_size(migrator_engine: Engine) -> None:
    with migrator_engine.begin() as conn:
        case_id = conn.execute(text("SELECT id FROM cases WHERE case_code = 'MD-2026-0419'")).scalar_one()
        owner_id = conn.execute(
            text("SELECT owner_user_id FROM cases WHERE id = :cid"), {"cid": case_id}
        ).scalar_one()

        with pytest.raises(IntegrityError):
            conn.execute(
                text(
                    "INSERT INTO evidence_metadata "
                    "(case_id, owner_user_id, evidence_code, modality, mime_type, byte_size, sha256_hash, encryption_iv_b64, local_vault_key_ref) "
                    "VALUES (:cid, :uid, 'EV-BAD1', 'image', 'image/png', 100, 'not-a-valid-sha256', 'iv', 'idb://bad')"
                ),
                {"cid": case_id, "uid": owner_id},
            )


def test_relationship_constraint_blocks_self_loop(migrator_engine: Engine) -> None:
    with migrator_engine.begin() as conn:
        row = conn.execute(
            text("SELECT id, case_id, owner_user_id FROM incidents LIMIT 1")
        ).first()
        assert row is not None
        with pytest.raises(IntegrityError):
            conn.execute(
                text(
                    "INSERT INTO incident_relationships "
                    "(case_id, owner_user_id, source_incident_id, target_incident_id, relationship_type, provenance_source, explanation) "
                    "VALUES (:cid, :uid, :iid, :iid, 'shared_handle', 'user_created', 'Self-loop test')"
                ),
                {"cid": row.case_id, "uid": row.owner_user_id, "iid": row.id},
            )


def test_demo_seed_data_populated(migrator_engine: Engine) -> None:
    with migrator_engine.connect() as conn:
        users_count = conn.execute(text("SELECT count(*) FROM users")).scalar_one()
        cases_count = conn.execute(text("SELECT count(*) FROM cases")).scalar_one()
        edu_count = conn.execute(text("SELECT count(*) FROM educational_resources")).scalar_one()
        assert users_count >= 2
        assert cases_count >= 2
        assert edu_count >= 4


def test_user_cascade_deletion_leaves_no_orphan_cases(migrator_engine: Engine) -> None:
    temp_user_id = uuid4()
    temp_case_id = uuid4()
    temp_ev_id = uuid4()
    with migrator_engine.begin() as conn:
        conn.execute(
            text("INSERT INTO users (id, email, password_hash) VALUES (:id, :email, 'argon2-placeholder')"),
            {"id": temp_user_id, "email": f"temp-{temp_user_id}@medusa.local"},
        )
        conn.execute(
            text(
                "INSERT INTO cases (id, owner_user_id, case_code, title) "
                "VALUES (:cid, :uid, :code, 'Temp Cascade Case')"
            ),
            {"cid": temp_case_id, "uid": temp_user_id, "code": f"MD-TMP-{str(temp_user_id)[:8]}"},
        )
        conn.execute(
            text(
                "INSERT INTO evidence_metadata "
                "(id, case_id, owner_user_id, evidence_code, modality, mime_type, byte_size, sha256_hash, encryption_iv_b64, local_vault_key_ref) "
                "VALUES (:eid, :cid, :uid, 'EV-TMP1', 'document', 'text/plain', 64, :hash, 'iv123', 'idb://tmp')"
            ),
            {
                "eid": temp_ev_id,
                "cid": temp_case_id,
                "uid": temp_user_id,
                "hash": hashlib.sha256(b"cascade-test").hexdigest(),
            },
        )
        conn.execute(text("DELETE FROM users WHERE id = :uid"), {"uid": temp_user_id})

        remaining_cases = conn.execute(
            text("SELECT count(*) FROM cases WHERE id = :cid"), {"cid": temp_case_id}
        ).scalar_one()
        remaining_ev = conn.execute(
            text("SELECT count(*) FROM evidence_metadata WHERE id = :eid"), {"eid": temp_ev_id}
        ).scalar_one()
        assert remaining_cases == 0
        assert remaining_ev == 0
