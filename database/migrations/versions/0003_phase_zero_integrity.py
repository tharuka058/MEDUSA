"""Enforce Phase 0 ownership, consent, and runtime role boundaries."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003_phase_zero_integrity"
down_revision = "0002_rls_policies"
branch_labels = None
depends_on = None

OWNER = "owner_user_id"
CASE_OWNER = ["case_id", OWNER]
SCOPED_KEYS = {
    "cases": ["id", OWNER],
    "incidents": ["id", *CASE_OWNER],
    "evidence_metadata": ["id", *CASE_OWNER],
    "digital_entities": ["id", *CASE_OWNER],
    "ai_analysis_runs": ["id", *CASE_OWNER],
}
CASE_TABLES = (
    "incidents", "evidence_metadata", "digital_entities",
    "ai_analysis_runs", "incident_relationships", "reports",
)
SCOPED_REFERENCES = [
    (table, "case", CASE_OWNER, "cases", SCOPED_KEYS["cases"], "CASCADE")
    for table in CASE_TABLES
] + [
    ("consent_receipts", "case", ["case_id", "user_id"], "cases", SCOPED_KEYS["cases"], "CASCADE"),
    ("incident_evidence_links", "incident", ["incident_id", *CASE_OWNER], "incidents", SCOPED_KEYS["incidents"], "CASCADE"),
    ("incident_evidence_links", "evidence", ["evidence_id", *CASE_OWNER], "evidence_metadata", SCOPED_KEYS["evidence_metadata"], "CASCADE"),
    ("incident_relationships", "source", ["source_incident_id", *CASE_OWNER], "incidents", SCOPED_KEYS["incidents"], "CASCADE"),
    ("incident_relationships", "target", ["target_incident_id", *CASE_OWNER], "incidents", SCOPED_KEYS["incidents"], "CASCADE"),
    ("incident_relationships", "entity", ["supporting_entity_id", *CASE_OWNER], "digital_entities", SCOPED_KEYS["digital_entities"], None),
    ("incident_relationships", "run", ["ai_run_id", *CASE_OWNER], "ai_analysis_runs", SCOPED_KEYS["ai_analysis_runs"], None),
    ("notifications", "run_owner", ["related_run_id", "user_id"], "ai_analysis_runs", ["id", OWNER], "CASCADE"),
    ("ai_analysis_runs", "consent_owner", ["consent_receipt_id", OWNER], "consent_receipts", ["id", "user_id"], None),
]

CONSENT_FK = "fk_ai_analysis_runs_consent_receipt_id_consent_receipts"


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_roles AS role
                WHERE role.rolname = 'medusa_app'
                  AND role.rolcanlogin
                  AND NOT (role.rolsuper OR role.rolbypassrls OR role.rolcreatedb
                           OR role.rolcreaterole OR role.rolreplication OR role.rolinherit)
                  AND NOT EXISTS (
                      SELECT 1 FROM pg_auth_members AS membership WHERE membership.member = role.oid
                  )
            ) THEN
                RAISE EXCEPTION 'The medusa_app database role must be a restricted login without memberships';
            END IF;
        END
        $$
    """)
    op.add_column("incident_evidence_links", sa.Column("case_id", postgresql.UUID(), nullable=True))
    op.execute("""
        UPDATE incident_evidence_links AS link SET case_id = incident.case_id
        FROM incidents AS incident WHERE incident.id = link.incident_id
    """)
    op.alter_column("incident_evidence_links", "case_id", nullable=False)
    for table, columns in SCOPED_KEYS.items():
        op.create_unique_constraint(f"uq_{table}_scope", table, columns)
    op.create_unique_constraint("uq_ai_analysis_runs_owner", "ai_analysis_runs", ["id", OWNER])
    op.create_unique_constraint("uq_consent_receipts_owner", "consent_receipts", ["id", "user_id"])
    op.drop_constraint(CONSENT_FK, "ai_analysis_runs", type_="foreignkey")
    for table, label, columns, target, target_columns, ondelete in SCOPED_REFERENCES:
        op.create_foreign_key(
            f"fk_{table}_{label}_scope", table, target, columns, target_columns, ondelete=ondelete,
        )

    op.execute("""
        CREATE FUNCTION public.medusa_ai_consent_scope(workflow text)
        RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
            SELECT CASE
                WHEN workflow IN ('harassment_detection', 'attack_chain_suggest', 'report_draft')
                    THEN 'ai_text_analysis'
                WHEN workflow = 'evidence_ocr_triage' THEN 'ai_image_screening'
            END
        $$
    """)
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM public.ai_analysis_runs AS run
                JOIN public.consent_receipts AS receipt ON receipt.id = run.consent_receipt_id
                WHERE (receipt.case_id IS NOT NULL AND receipt.case_id <> run.case_id)
                   OR receipt.scope IS DISTINCT FROM public.medusa_ai_consent_scope(run.workflow_name)
                   OR receipt.provider_disclosed IS DISTINCT FROM run.model_provider
                   OR NOT receipt.granted
            ) THEN
                RAISE EXCEPTION 'Existing AI runs have inconsistent consent; reconcile records before migrating';
            END IF;
        END
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.medusa_validate_ai_consent() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
        BEGIN
            IF TG_OP = 'UPDATE'
                AND NEW.status IN ('failed', 'cancelled')
                AND ROW(NEW.id, NEW.case_id, NEW.owner_user_id, NEW.consent_receipt_id,
                        NEW.workflow_name, NEW.model_provider, NEW.findings_json)
                    IS NOT DISTINCT FROM
                    ROW(OLD.id, OLD.case_id, OLD.owner_user_id, OLD.consent_receipt_id,
                        OLD.workflow_name, OLD.model_provider, OLD.findings_json)
            THEN
                RETURN NEW;
            END IF;

            PERFORM 1 FROM public.consent_receipts AS receipt
            WHERE receipt.id = NEW.consent_receipt_id
              AND receipt.user_id = NEW.owner_user_id
              AND (receipt.case_id IS NULL OR receipt.case_id = NEW.case_id)
              AND receipt.scope = public.medusa_ai_consent_scope(NEW.workflow_name)
              AND receipt.provider_disclosed = NEW.model_provider
              AND receipt.granted
              AND receipt.granted_at <= statement_timestamp()
              AND receipt.revoked_at IS NULL
            FOR SHARE;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Active matching consent is required' USING ERRCODE = '23514';
            END IF;
            RETURN NEW;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER validate_ai_consent BEFORE INSERT OR UPDATE ON ai_analysis_runs
        FOR EACH ROW EXECUTE FUNCTION public.medusa_validate_ai_consent()
    """)
    op.execute("""
        CREATE FUNCTION public.medusa_protect_consent_receipt() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN
            IF (to_jsonb(NEW) - 'revoked_at') IS DISTINCT FROM (to_jsonb(OLD) - 'revoked_at')
                OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)
            THEN
                RAISE EXCEPTION 'Consent receipts are immutable except for initial revocation' USING ERRCODE = '23514';
            END IF;
            RETURN NEW;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER protect_consent_receipt BEFORE UPDATE ON consent_receipts
        FOR EACH ROW EXECUTE FUNCTION public.medusa_protect_consent_receipt()
    """)
    op.execute("""
        CREATE FUNCTION public.medusa_validate_report_selection() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM unnest(NEW.selected_incident_ids) AS item(id)
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.incidents AS incident
                    WHERE incident.id = item.id AND incident.case_id = NEW.case_id
                      AND incident.owner_user_id = NEW.owner_user_id
                )
            ) OR EXISTS (
                SELECT 1 FROM unnest(NEW.selected_evidence_ids) AS item(id)
                WHERE NOT EXISTS (
                    SELECT 1 FROM public.evidence_metadata AS evidence
                    WHERE evidence.id = item.id AND evidence.case_id = NEW.case_id
                      AND evidence.owner_user_id = NEW.owner_user_id
                )
            ) THEN
                RAISE EXCEPTION 'Report selections must belong to the report case' USING ERRCODE = '23514';
            END IF;
            RETURN NEW;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER validate_report_selection BEFORE INSERT OR UPDATE ON reports
        FOR EACH ROW EXECUTE FUNCTION public.medusa_validate_report_selection()
    """)
    # Validate existing selections without changing valid data.
    op.execute("UPDATE reports SET selected_incident_ids = selected_incident_ids")
    op.execute("""
        CREATE FUNCTION public.medusa_keep_record_scope() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN
            IF ROW(NEW.id, NEW.case_id, NEW.owner_user_id)
                IS DISTINCT FROM ROW(OLD.id, OLD.case_id, OLD.owner_user_id)
            THEN
                RAISE EXCEPTION 'The record scope is immutable' USING ERRCODE = '23514';
            END IF;
            RETURN NEW;
        END
        $$
    """)
    for table in ("incidents", "evidence_metadata"):
        op.execute(f"""
            CREATE TRIGGER keep_record_scope BEFORE UPDATE ON {table}
            FOR EACH ROW EXECUTE FUNCTION public.medusa_keep_record_scope()
        """)

    # Request-scoped authentication will be introduced in Phase 1.
    op.execute("DROP POLICY users_insert_register ON users")
    op.execute("""
        ALTER POLICY users_select_self ON users
        USING (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    """)
    op.execute("""
        ALTER POLICY auth_sessions_owner_isolation ON auth_sessions
        USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    """)
    op.execute("REVOKE INSERT ON users FROM medusa_app")
    op.execute("REVOKE UPDATE, DELETE ON audit_events FROM medusa_app")
    op.execute("REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM medusa_app")
    op.execute("""
        ALTER DEFAULT PRIVILEGES IN SCHEMA public
        REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM medusa_app
    """)
    op.execute("ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM medusa_app")


def downgrade() -> None:
    for table in ("incidents", "evidence_metadata"):
        op.execute(f"DROP TRIGGER IF EXISTS keep_record_scope ON {table}")
    op.execute("DROP FUNCTION IF EXISTS public.medusa_keep_record_scope()")
    for table, trigger, function in (
        ("reports", "validate_report_selection", "medusa_validate_report_selection"),
        ("consent_receipts", "protect_consent_receipt", "medusa_protect_consent_receipt"),
        ("ai_analysis_runs", "validate_ai_consent", "medusa_validate_ai_consent"),
    ):
        op.execute(f"DROP TRIGGER {trigger} ON {table}")
        op.execute(f"DROP FUNCTION public.{function}()")
    op.execute("DROP FUNCTION public.medusa_ai_consent_scope(text)")
    for table, label, *_ in reversed(SCOPED_REFERENCES):
        op.drop_constraint(f"fk_{table}_{label}_scope", table, type_="foreignkey")
    op.create_foreign_key(CONSENT_FK, "ai_analysis_runs", "consent_receipts",
                          ["consent_receipt_id"], ["id"], ondelete="RESTRICT")
    op.drop_constraint("uq_consent_receipts_owner", "consent_receipts", type_="unique")
    op.drop_constraint("uq_ai_analysis_runs_owner", "ai_analysis_runs", type_="unique")
    for table in reversed(SCOPED_KEYS):
        op.drop_constraint(f"uq_{table}_scope", table, type_="unique")
    op.drop_column("incident_evidence_links", "case_id")
    op.execute("GRANT INSERT ON users TO medusa_app")
    op.execute("GRANT UPDATE, DELETE ON audit_events TO medusa_app")
    op.execute("""
        CREATE POLICY users_insert_register ON users FOR INSERT
        WITH CHECK (current_setting('app.auth_register_flow', true) = 'true')
    """)
    op.execute("""
        ALTER POLICY users_select_self ON users USING (
            id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            OR email = NULLIF(current_setting('app.auth_lookup_email', true), '')::citext
        )
    """)
    op.execute("""
        ALTER POLICY auth_sessions_owner_isolation ON auth_sessions USING (
            user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            OR refresh_token_hash = NULLIF(current_setting('app.auth_refresh_hash', true), '')
        )
    """)
