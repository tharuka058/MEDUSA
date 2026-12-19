"""Mutual Trusted Circle verification through short-lived, code-matched sessions.

One person starts a check and tells the other a one-time invite code outside the app. The other
person joins with that code in their own account. Both then compare a short code and confirm it.
Only then do both contact entries become mutually verified. Sessions are deleted when the check
ends, so no lasting link between the two accounts is kept.

The runtime role may read sessions it takes part in, start one for its own contact and cancel one.
Joining and confirming change rows of another account, so they run only through the narrow
SECURITY DEFINER functions below.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0011_contact_verification"
down_revision = "0010_password_reset"

ME = "NULLIF(current_setting('app.current_user_id', true), '')::uuid"
SIGNATURES = (
    "medusa_contact_verification_join(text, uuid, integer)",
    "medusa_contact_verification_confirm(uuid, boolean)",
)


def upgrade():
    op.create_table(
        "contact_verifications",
        sa.Column("id", UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("initiator_user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("initiator_contact_id", UUID(as_uuid=True), nullable=False),
        sa.Column("code_hash", sa.CHAR(64), nullable=False),
        sa.Column("initiator_nonce", sa.CHAR(64), server_default=sa.text("encode(gen_random_bytes(32), 'hex')"), nullable=False),
        sa.Column("responder_user_id", UUID(as_uuid=True), nullable=True),
        sa.Column("responder_contact_id", UUID(as_uuid=True), nullable=True),
        sa.Column("responder_nonce", sa.CHAR(64), nullable=True),
        sa.Column("initiator_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("responder_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_contact_verifications"),
        sa.ForeignKeyConstraint(["initiator_user_id"], ["users.id"],
                                name="fk_contact_verifications_initiator_user_id_users", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["initiator_contact_id"], ["trusted_contacts.id"],
                                name="fk_contact_verifications_initiator_contact_id_trusted_contacts", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["responder_user_id"], ["users.id"],
                                name="fk_contact_verifications_responder_user_id_users", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["responder_contact_id"], ["trusted_contacts.id"],
                                name="fk_contact_verifications_responder_contact_id_trusted_contacts", ondelete="CASCADE"),
        sa.UniqueConstraint("code_hash", name="uq_contact_verifications_code_hash"),
        sa.UniqueConstraint("initiator_contact_id", name="uq_contact_verifications_initiator_contact_id"),
        sa.UniqueConstraint("responder_contact_id", name="uq_contact_verifications_responder_contact_id"),
        sa.CheckConstraint("code_hash ~ '^[0-9a-f]{64}$' AND initiator_nonce ~ '^[0-9a-f]{64}$' "
                           "AND (responder_nonce IS NULL OR responder_nonce ~ '^[0-9a-f]{64}$')",
                           name="ck_contact_verifications_hex"),
        sa.CheckConstraint("expires_at > created_at AND expires_at <= created_at + interval '30 minutes'",
                           name="ck_contact_verifications_short_lived"),
        sa.CheckConstraint(
            "(responder_user_id IS NULL AND responder_contact_id IS NULL AND responder_nonce IS NULL "
            "AND initiator_confirmed_at IS NULL AND responder_confirmed_at IS NULL) OR "
            "(responder_user_id IS NOT NULL AND responder_contact_id IS NOT NULL AND responder_nonce IS NOT NULL "
            "AND responder_user_id <> initiator_user_id)",
            name="ck_contact_verifications_joined",
        ),
    )
    op.create_index("idx_contact_verifications_responder", "contact_verifications", ["responder_user_id"])

    op.execute("ALTER TABLE contact_verifications ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE contact_verifications FORCE ROW LEVEL SECURITY")
    op.execute(f"""
        CREATE POLICY contact_verifications_select_participant ON contact_verifications
            FOR SELECT USING (initiator_user_id = {ME} OR responder_user_id = {ME})
    """)
    op.execute(f"""
        CREATE POLICY contact_verifications_insert_initiator ON contact_verifications
            FOR INSERT WITH CHECK (
                initiator_user_id = {ME}
                AND responder_user_id IS NULL
                AND EXISTS (SELECT 1 FROM trusted_contacts AS c
                            WHERE c.id = initiator_contact_id AND c.owner_user_id = {ME})
            )
    """)
    op.execute(f"""
        CREATE POLICY contact_verifications_delete_participant ON contact_verifications
            FOR DELETE USING (initiator_user_id = {ME} OR responder_user_id = {ME})
    """)
    # No UPDATE grant: joining and confirming go through the definer functions only.
    op.execute("GRANT SELECT, INSERT, DELETE ON contact_verifications TO medusa_app")

    op.execute(f"""
        CREATE FUNCTION public.medusa_contact_verification_join(digest text, contact uuid, hourly_limit integer)
        RETURNS TABLE (outcome text, verification_id uuid)
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        DECLARE
            caller uuid := {ME};
            pending public.contact_verifications%ROWTYPE;
        BEGIN
            IF caller IS NULL OR hourly_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'invalid verification call'; END IF;
            -- Rejected codes are counted per account, so invite codes cannot be guessed at scale.
            IF (SELECT count(*) FROM public.audit_events AS a
                WHERE a.actor_user_id = caller AND a.event_type = 'trusted_contact.verification_code_rejected'
                  AND a.created_at > statement_timestamp() - interval '1 hour') >= hourly_limit THEN
                RETURN QUERY SELECT 'rate_limited'::text, NULL::uuid; RETURN;
            END IF;
            PERFORM 1 FROM public.trusted_contacts AS c WHERE c.id = contact AND c.owner_user_id = caller FOR UPDATE;
            IF NOT FOUND THEN RETURN QUERY SELECT 'contact_missing'::text, NULL::uuid; RETURN; END IF;

            DELETE FROM public.contact_verifications AS v WHERE v.expires_at < statement_timestamp() - interval '1 day';
            SELECT v.* INTO pending FROM public.contact_verifications AS v WHERE v.code_hash = digest FOR UPDATE;
            IF NOT FOUND OR pending.expires_at <= statement_timestamp() OR pending.responder_user_id IS NOT NULL
               OR pending.initiator_user_id = caller THEN
                INSERT INTO public.audit_events (actor_user_id, event_type, resource_type, outcome)
                VALUES (caller, 'trusted_contact.verification_code_rejected', 'trusted_contact', 'denied');
                RETURN QUERY SELECT 'invalid'::text, NULL::uuid; RETURN;
            END IF;

            -- One active check per contact entry.
            DELETE FROM public.contact_verifications AS v
            WHERE (v.initiator_contact_id = contact OR v.responder_contact_id = contact) AND v.id <> pending.id;
            UPDATE public.contact_verifications AS v
            SET responder_user_id = caller, responder_contact_id = contact,
                responder_nonce = encode(public.gen_random_bytes(32), 'hex')
            WHERE v.id = pending.id;
            INSERT INTO public.audit_events (actor_user_id, event_type, resource_type, resource_id, outcome)
            VALUES (caller, 'trusted_contact.verification_joined', 'trusted_contact', contact, 'success');
            RETURN QUERY SELECT 'ok'::text, pending.id;
        END
        $$
    """)
    op.execute(f"""
        CREATE FUNCTION public.medusa_contact_verification_confirm(session_id uuid, matches boolean)
        RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        DECLARE
            caller uuid := {ME};
            pending public.contact_verifications%ROWTYPE;
        BEGIN
            IF caller IS NULL THEN RAISE EXCEPTION 'invalid verification call'; END IF;
            SELECT v.* INTO pending FROM public.contact_verifications AS v
            WHERE v.id = session_id AND (v.initiator_user_id = caller OR v.responder_user_id = caller)
              AND v.responder_user_id IS NOT NULL AND v.expires_at > statement_timestamp()
            FOR UPDATE;
            IF NOT FOUND THEN RETURN 'missing'; END IF;

            IF NOT matches THEN
                -- Possibly the wrong person joined: neither side stays verified.
                UPDATE public.trusted_contacts AS c SET verification_status = 'pending', updated_at = statement_timestamp()
                WHERE c.id IN (pending.initiator_contact_id, pending.responder_contact_id);
                DELETE FROM public.contact_verifications AS v WHERE v.id = pending.id;
                INSERT INTO public.audit_events (actor_user_id, event_type, resource_type, outcome)
                VALUES (caller, 'trusted_contact.verification_mismatch', 'trusted_contact', 'denied');
                RETURN 'mismatch';
            END IF;

            IF caller = pending.initiator_user_id THEN
                UPDATE public.contact_verifications AS v SET initiator_confirmed_at = statement_timestamp() WHERE v.id = pending.id
                RETURNING v.* INTO pending;
            ELSE
                UPDATE public.contact_verifications AS v SET responder_confirmed_at = statement_timestamp() WHERE v.id = pending.id
                RETURNING v.* INTO pending;
            END IF;
            IF pending.initiator_confirmed_at IS NULL OR pending.responder_confirmed_at IS NULL THEN
                RETURN 'waiting';
            END IF;

            UPDATE public.trusted_contacts AS c SET verification_status = 'mutually_verified', updated_at = statement_timestamp()
            WHERE c.id IN (pending.initiator_contact_id, pending.responder_contact_id);
            DELETE FROM public.contact_verifications AS v WHERE v.id = pending.id;
            INSERT INTO public.audit_events (actor_user_id, event_type, resource_type, resource_id, outcome)
            VALUES (pending.initiator_user_id, 'trusted_contact.verified', 'trusted_contact', pending.initiator_contact_id, 'success'),
                   (pending.responder_user_id, 'trusted_contact.verified', 'trusted_contact', pending.responder_contact_id, 'success');
            RETURN 'verified';
        END
        $$
    """)
    for signature in SIGNATURES:
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION public.{signature} TO medusa_app")


def downgrade():
    for signature in reversed(SIGNATURES):
        op.execute(f"DROP FUNCTION public.{signature}")
    op.execute("REVOKE SELECT, INSERT, DELETE ON contact_verifications FROM medusa_app")
    op.drop_index("idx_contact_verifications_responder", table_name="contact_verifications")
    op.drop_table("contact_verifications")
