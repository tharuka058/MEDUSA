"""Single-use, hashed, short-lived password reset tokens behind narrow definer functions.

The runtime role (medusa_app) can only SELECT its own rows under FORCE ROW LEVEL SECURITY.
Issuing and consuming happen in SECURITY DEFINER functions that, like the 0004 login entry
points, never return whether an address belongs to an account to the caller's client.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0010_password_reset"
down_revision = "0009_prevention"

SIGNATURES = (
    "medusa_password_reset_issue(text, text, integer, integer)",
    "medusa_password_reset_consume(text, text)",
)


def upgrade():
    op.create_table(
        "password_reset_tokens",
        sa.Column("id", UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("token_hash", sa.CHAR(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("invalidated_reason", sa.String(length=24), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_password_reset_tokens"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_password_reset_tokens_user_id_users", ondelete="CASCADE"),
        sa.UniqueConstraint("token_hash", name="uq_password_reset_tokens_token_hash"),
        sa.CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="ck_password_reset_tokens_token_hash_hex"),
        sa.CheckConstraint(
            "expires_at > created_at AND expires_at <= created_at + interval '1 hour'",
            name="ck_password_reset_tokens_short_lived",
        ),
        sa.CheckConstraint(
            "(used_at IS NULL AND invalidated_reason IS NULL) OR "
            "(used_at IS NOT NULL AND invalidated_reason IN ('used', 'superseded'))",
            name="ck_password_reset_tokens_single_use",
        ),
    )
    op.create_index("idx_password_reset_tokens_user_created", "password_reset_tokens",
                    ["user_id", sa.text("created_at DESC")])

    op.execute("ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE password_reset_tokens FORCE ROW LEVEL SECURITY")
    op.execute("""
        CREATE POLICY password_reset_tokens_select_self ON password_reset_tokens
            FOR SELECT
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    """)
    # Read-only for the runtime role; writes happen only through the functions below.
    op.execute("GRANT SELECT ON password_reset_tokens TO medusa_app")

    op.execute("""
        CREATE FUNCTION public.medusa_password_reset_issue(address text, digest text, ttl_minutes integer, hourly_limit integer)
        RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        DECLARE account uuid;
        BEGIN
            IF ttl_minutes NOT BETWEEN 5 AND 60 OR hourly_limit NOT BETWEEN 1 AND 10 THEN
                RAISE EXCEPTION 'invalid reset policy';
            END IF;
            SELECT u.id INTO account FROM public.users AS u
            WHERE u.email OPERATOR(public.=) address::public.citext AND u.is_active
            FOR UPDATE;
            IF NOT FOUND THEN RETURN false; END IF;

            DELETE FROM public.password_reset_tokens AS t
            WHERE t.user_id = account AND t.created_at < statement_timestamp() - interval '1 day';
            -- Per-account cap so one address cannot be flooded with messages.
            IF (SELECT count(*) FROM public.password_reset_tokens AS t
                WHERE t.user_id = account AND t.created_at > statement_timestamp() - interval '1 hour') >= hourly_limit THEN
                RETURN false;
            END IF;

            UPDATE public.password_reset_tokens AS t
            SET used_at = statement_timestamp(), invalidated_reason = 'superseded'
            WHERE t.user_id = account AND t.used_at IS NULL;
            INSERT INTO public.password_reset_tokens (user_id, token_hash, created_at, expires_at)
            VALUES (account, digest, statement_timestamp(), statement_timestamp() + make_interval(mins => ttl_minutes));
            INSERT INTO public.audit_events (actor_user_id, event_type, resource_type, outcome)
            VALUES (account, 'auth.password_reset_requested', 'user', 'success');
            RETURN true;
        END
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.medusa_password_reset_consume(digest text, new_hash text)
        RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        DECLARE token public.password_reset_tokens%ROWTYPE;
        BEGIN
            SELECT t.* INTO token FROM public.password_reset_tokens AS t WHERE t.token_hash = digest;
            IF NOT FOUND THEN RETURN NULL; END IF;
            -- Lock the account first, matching the refresh rotation order, then re-read the token.
            PERFORM 1 FROM public.users AS u WHERE u.id = token.user_id AND u.is_active FOR UPDATE;
            IF NOT FOUND THEN RETURN NULL; END IF;
            SELECT t.* INTO token FROM public.password_reset_tokens AS t WHERE t.token_hash = digest FOR UPDATE;
            IF NOT FOUND OR token.used_at IS NOT NULL OR token.expires_at <= statement_timestamp() THEN
                RETURN NULL;
            END IF;

            UPDATE public.users AS u SET password_hash = new_hash, updated_at = statement_timestamp()
            WHERE u.id = token.user_id;
            UPDATE public.password_reset_tokens AS t
            SET used_at = statement_timestamp(),
                invalidated_reason = CASE WHEN t.id = token.id THEN 'used' ELSE 'superseded' END
            WHERE t.user_id = token.user_id AND t.used_at IS NULL;
            -- Sign out every device, including one an abuser may control.
            UPDATE public.auth_sessions AS s
            SET revoked_at = statement_timestamp(), revocation_reason = 'password_reset'
            WHERE s.user_id = token.user_id AND s.revoked_at IS NULL;
            INSERT INTO public.audit_events (actor_user_id, event_type, resource_type, outcome)
            VALUES (token.user_id, 'auth.password_reset_completed', 'user', 'success');
            RETURN token.user_id;
        END
        $$
    """)
    for signature in SIGNATURES:
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION public.{signature} TO medusa_app")


def downgrade():
    for signature in reversed(SIGNATURES):
        op.execute(f"DROP FUNCTION public.{signature}")
    op.execute("REVOKE SELECT ON password_reset_tokens FROM medusa_app")
    op.drop_index("idx_password_reset_tokens_user_created", table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")
