"""Add narrowly scoped authentication entry points without relaxing RLS."""

from alembic import op

revision = "0004_secure_auth"
down_revision = "0003_phase_zero_integrity"
branch_labels = None
depends_on = None

SIGNATURES = (
    "medusa_register(uuid, text, text)",
    "medusa_login_lookup(text)",
    "medusa_rotate_refresh(text, text)",
    "medusa_revoke_session(uuid, text)",
)


def upgrade():
    op.execute("REVOKE UPDATE ON public.users, public.auth_sessions FROM medusa_app")
    op.execute("""
        CREATE FUNCTION public.medusa_register(account_id uuid, address text, digest text)
        RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            WITH inserted AS (
                INSERT INTO public.users (id, email, password_hash)
                VALUES (account_id, address::public.citext, digest)
                ON CONFLICT (email) DO NOTHING RETURNING id
            )
            SELECT EXISTS (SELECT 1 FROM inserted)
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.medusa_login_lookup(address text)
        RETURNS TABLE (id uuid, password_hash text)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
            SELECT u.id, u.password_hash FROM public.users AS u
            WHERE u.email OPERATOR(public.=) address::public.citext AND u.is_active
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.medusa_rotate_refresh(old_digest text, new_digest text)
        RETURNS TABLE (user_id uuid, session_id uuid)
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        DECLARE token public.auth_sessions%ROWTYPE;
        DECLARE account uuid;
        BEGIN
            SELECT s.user_id INTO account FROM public.auth_sessions AS s
            WHERE s.refresh_token_hash = old_digest;
            IF NOT FOUND THEN RETURN; END IF;

            -- Serialize rotation and revocation for this account, including retries of old tokens.
            PERFORM 1 FROM public.users AS u WHERE u.id = account AND u.is_active FOR UPDATE;
            IF NOT FOUND THEN RETURN; END IF;

            SELECT s.* INTO token FROM public.auth_sessions AS s WHERE s.refresh_token_hash = old_digest;
            IF NOT FOUND OR token.expires_at <= statement_timestamp() THEN RETURN; END IF;
            IF token.revoked_at IS NOT NULL THEN
                IF token.revocation_reason = 'rotated' THEN
                    UPDATE public.auth_sessions AS s
                    SET revoked_at = statement_timestamp(), revocation_reason = 'reuse'
                    WHERE s.user_id = account AND s.token_family_id = token.token_family_id
                      AND s.revoked_at IS NULL;
                    IF FOUND THEN
                        INSERT INTO public.audit_events (actor_user_id, event_type, resource_type, outcome)
                        VALUES (account, 'auth.token_reuse_revoked', 'auth_session', 'success');
                    END IF;
                END IF;
                RETURN;
            END IF;

            UPDATE public.auth_sessions AS s
            SET revoked_at = statement_timestamp(), revocation_reason = 'rotated'
            WHERE s.id = token.id;
            RETURN QUERY INSERT INTO public.auth_sessions AS s
                (user_id, token_family_id, refresh_token_hash, device_label, expires_at)
            VALUES (account, token.token_family_id, new_digest, token.device_label, token.expires_at)
            RETURNING s.user_id, s.id;
        END
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.medusa_revoke_session(session uuid, reason text)
        RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        DECLARE account uuid := NULLIF(current_setting('app.current_user_id', true), '')::uuid;
        DECLARE family uuid;
        BEGIN
            PERFORM 1 FROM public.users AS u WHERE u.id = account FOR UPDATE;
            IF NOT FOUND THEN RETURN false; END IF;
            SELECT s.token_family_id INTO family FROM public.auth_sessions AS s
            WHERE s.id = session AND s.user_id = account;
            IF NOT FOUND THEN RETURN false; END IF;
            UPDATE public.auth_sessions AS s
            SET revoked_at = statement_timestamp(), revocation_reason = reason
            WHERE s.user_id = account AND s.token_family_id = family AND s.revoked_at IS NULL;
            RETURN true;
        END
        $$
    """)
    for signature in SIGNATURES:
        op.execute(f"REVOKE ALL ON FUNCTION public.{signature} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION public.{signature} TO medusa_app")


def downgrade():
    for signature in reversed(SIGNATURES):
        op.execute(f"DROP FUNCTION public.{signature}")
    op.execute("GRANT UPDATE ON public.users, public.auth_sessions TO medusa_app")
