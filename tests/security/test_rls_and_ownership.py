"""Security tests verifying PostgreSQL restricted roles, RLS isolation, and consent constraints."""

import pytest
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError, ProgrammingError

AMARA_ID = "11111111-1111-4111-8111-111111111101"
NIMALI_ID = "22222222-2222-4222-8222-222222222202"
AMARA_CASE_ID = "33333333-3333-4333-8333-333333333301"


def test_app_role_is_restricted_non_superuser(app_engine: Engine) -> None:
    with app_engine.connect() as conn:
        role_info = conn.execute(
            text(
                "SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole "
                "FROM pg_roles WHERE rolname = current_user"
            )
        ).first()
        assert role_info is not None
        assert role_info.rolsuper is False
        assert role_info.rolbypassrls is False
        assert role_info.rolcreatedb is False
        assert role_info.rolcreaterole is False


def test_rls_blocks_unscoped_reads_on_private_tables(app_engine: Engine) -> None:
    private_tables = [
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
    ]
    with app_engine.connect() as conn:
        for table in private_tables:
            count = conn.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()
            assert count == 0, f"Unscoped query leaked rows from {table}"


def test_cross_user_read_isolation_under_rls(app_engine: Engine) -> None:
    with app_engine.begin() as conn:
        conn.execute(text("SELECT set_config('app.current_user_id', :uid, true)"), {"uid": NIMALI_ID})

        # Nimali sees only her own case, never Amara's MD-2026-0419
        cases = conn.execute(text("SELECT case_code FROM cases")).scalars().all()
        assert "MD-2026-0420" in cases
        assert "MD-2026-0419" not in cases

        # Nimali sees zero of Amara's incidents, evidence, AI runs, reports, contacts, or consents
        amara_incidents = conn.execute(
            text("SELECT count(*) FROM incidents WHERE case_id = :cid"), {"cid": AMARA_CASE_ID}
        ).scalar_one()
        amara_evidence = conn.execute(
            text("SELECT count(*) FROM evidence_metadata WHERE case_id = :cid"), {"cid": AMARA_CASE_ID}
        ).scalar_one()
        amara_runs = conn.execute(
            text("SELECT count(*) FROM ai_analysis_runs WHERE case_id = :cid"), {"cid": AMARA_CASE_ID}
        ).scalar_one()
        amara_reports = conn.execute(
            text("SELECT count(*) FROM reports WHERE case_id = :cid"), {"cid": AMARA_CASE_ID}
        ).scalar_one()

        assert amara_incidents == 0
        assert amara_evidence == 0
        assert amara_runs == 0
        assert amara_reports == 0


def test_cross_user_write_blocked_by_rls(app_engine: Engine) -> None:
    with app_engine.begin() as conn:
        conn.execute(text("SELECT set_config('app.current_user_id', :uid, true)"), {"uid": NIMALI_ID})

        # Cross-tenant INSERT targeting Amara's owner_user_id must fail RLS WITH CHECK
        with pytest.raises(ProgrammingError):
            conn.execute(
                text(
                    "INSERT INTO cases (owner_user_id, case_code, title) "
                    "VALUES (:victim_uid, 'MD-HIJACK-01', 'Cross-tenant insert attempt')"
                ),
                {"victim_uid": AMARA_ID},
            )


def test_educational_resources_public_read_only_for_app_role(app_engine: Engine) -> None:
    with app_engine.begin() as conn:
        count = conn.execute(text("SELECT count(*) FROM educational_resources")).scalar_one()
        assert count >= 4

        with pytest.raises(ProgrammingError):
            conn.execute(
                text(
                    "INSERT INTO educational_resources "
                    "(slug, category, language, title, body_markdown, verified_at) "
                    "VALUES ('tamper', 'helpline', 'en', 'Tamper', 'Blocked', now())"
                )
            )


def test_audit_events_cannot_be_updated_or_deleted_by_app_role(app_engine: Engine) -> None:
    with app_engine.begin() as conn:
        conn.execute(text("SELECT set_config('app.current_user_id', :uid, true)"), {"uid": AMARA_ID})
        for statement in ("UPDATE audit_events SET outcome = 'error'", "DELETE FROM audit_events"):
            with pytest.raises(ProgrammingError), conn.begin_nested():
                conn.execute(text(statement))


def test_ai_analysis_run_requires_consent_receipt(migrator_engine: Engine) -> None:
    with migrator_engine.begin() as conn:
        with pytest.raises(IntegrityError):
            conn.execute(
                text(
                    "INSERT INTO ai_analysis_runs "
                    "(case_id, owner_user_id, consent_receipt_id, workflow_name, input_language, model_provider, model_version) "
                    "VALUES (:cid, :uid, NULL, 'harassment_detection', 'en', 'local_rules', 'v1')"
                ),
                {"cid": AMARA_CASE_ID, "uid": AMARA_ID},
            )
