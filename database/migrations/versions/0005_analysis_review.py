"""Store reviewer decisions separately and preserve consent guards on inference writes."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005_analysis_review"
down_revision = "0004_secure_auth"
branch_labels = None
depends_on = None


def install_guard(allow_review: bool) -> None:
    review_only = """
            IF TG_OP = 'UPDATE' AND OLD.status = 'completed'
                AND (to_jsonb(NEW) - 'review_json') = (to_jsonb(OLD) - 'review_json')
            THEN
                RETURN NEW;
            END IF;
    """ if allow_review else ""
    op.execute(f"""
        CREATE OR REPLACE FUNCTION public.medusa_validate_ai_consent() RETURNS trigger
        LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
        BEGIN
            {review_only}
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


def upgrade() -> None:
    op.add_column("ai_analysis_runs", sa.Column(
        "review_json", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb"),
    ))
    install_guard(True)


def downgrade() -> None:
    install_guard(False)
    op.drop_column("ai_analysis_runs", "review_json")
