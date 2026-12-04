"""Extend the existing AI consent guard to the advanced workflows."""

from alembic import op

revision = "0008_advanced_detection"
down_revision = "0007_reporting_recovery"


def upgrade():
    op.execute("""
        CREATE OR REPLACE FUNCTION public.medusa_ai_consent_scope(workflow text)
        RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
            SELECT CASE
                WHEN workflow IN ('harassment_detection', 'attack_chain_suggest', 'report_draft',
                                  'profile_assessment', 'conversation_patterns') THEN 'ai_text_analysis'
                WHEN workflow IN ('evidence_ocr_triage', 'image_screening') THEN 'ai_image_screening'
            END
        $$
    """)


def downgrade():
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM public.ai_analysis_runs
                     WHERE workflow_name IN ('profile_assessment', 'conversation_patterns', 'image_screening'))
          THEN RAISE EXCEPTION 'Remove or archive advanced analysis records before downgrade'; END IF;
        END $$
    """)
    op.execute("""
        CREATE OR REPLACE FUNCTION public.medusa_ai_consent_scope(workflow text)
        RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
            SELECT CASE WHEN workflow IN ('harassment_detection', 'attack_chain_suggest', 'report_draft')
                    THEN 'ai_text_analysis' WHEN workflow = 'evidence_ocr_triage' THEN 'ai_image_screening' END
        $$
    """)
