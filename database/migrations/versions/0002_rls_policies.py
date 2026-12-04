"""Enable and force PostgreSQL Row-Level Security policies and restrict medusa_app role.

Revision ID: 0002_rls_policies
Revises: 0001_initial_schema
Create Date: 2026-12-04 20:26:00
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0002_rls_policies"
down_revision: Union[str, Sequence[str], None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

USER_ID_TABLES = (
    "user_profiles",
    "user_preferences",
    "consent_receipts",
    "notifications",
)

OWNER_USER_ID_TABLES = (
    "cases",
    "incidents",
    "digital_entities",
    "evidence_metadata",
    "incident_evidence_links",
    "incident_relationships",
    "ai_analysis_runs",
    "reports",
    "trusted_contacts",
)


def upgrade() -> None:
    op.execute("GRANT USAGE ON SCHEMA public TO medusa_app")
    tables = ("users", "auth_sessions", "audit_events", *USER_ID_TABLES, *OWNER_USER_ID_TABLES)
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {', '.join(tables)} TO medusa_app")
    op.execute("GRANT SELECT ON educational_resources, alembic_version TO medusa_app")

    # users: self-isolated by app.current_user_id (with scoped login/register flags)
    op.execute("ALTER TABLE users ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE users FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY users_select_self ON users
            FOR SELECT
            USING (
                id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                OR email = NULLIF(current_setting('app.auth_lookup_email', true), '')::citext
            )
        """
    )
    op.execute(
        """
        CREATE POLICY users_insert_register ON users
            FOR INSERT
            WITH CHECK (
                current_setting('app.auth_register_flow', true) = 'true'
            )
        """
    )
    op.execute(
        """
        CREATE POLICY users_update_delete_self ON users
            FOR UPDATE
            USING (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
        """
    )
    op.execute(
        """
        CREATE POLICY users_delete_self ON users
            FOR DELETE
            USING (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
        """
    )

    # auth_sessions: owner isolated (or exact refresh hash during token rotation)
    op.execute("ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY auth_sessions_owner_isolation ON auth_sessions
            USING (
                user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
                OR refresh_token_hash = NULLIF(current_setting('app.auth_refresh_hash', true), '')
            )
            WITH CHECK (
                user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        """
    )

    for table in USER_ID_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY {table}_user_isolation ON {table}
                USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
                WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            """
        )

    for table in OWNER_USER_ID_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"""
            CREATE POLICY {table}_owner_isolation ON {table}
                USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
                WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            """
        )

    # audit_events: actor can read/insert own events; cannot update/delete audit trail
    op.execute("ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE audit_events FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY audit_events_select_actor ON audit_events
            FOR SELECT
            USING (actor_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
        """
    )
    op.execute(
        """
        CREATE POLICY audit_events_insert_actor ON audit_events
            FOR INSERT
            WITH CHECK (
                actor_user_id IS NULL
                OR actor_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
            )
        """
    )

    # educational_resources: public read-only
    op.execute("ALTER TABLE educational_resources ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE educational_resources FORCE ROW LEVEL SECURITY")
    op.execute(
        """
        CREATE POLICY educational_resources_public_read ON educational_resources
            FOR SELECT
            USING (true)
        """
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS educational_resources_public_read ON educational_resources")
    op.execute("ALTER TABLE educational_resources NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE educational_resources DISABLE ROW LEVEL SECURITY")

    op.execute("DROP POLICY IF EXISTS audit_events_insert_actor ON audit_events")
    op.execute("DROP POLICY IF EXISTS audit_events_select_actor ON audit_events")
    op.execute("ALTER TABLE audit_events NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE audit_events DISABLE ROW LEVEL SECURITY")

    for table in OWNER_USER_ID_TABLES:
        op.execute(f"DROP POLICY IF EXISTS {table}_owner_isolation ON {table}")
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")

    for table in USER_ID_TABLES:
        op.execute(f"DROP POLICY IF EXISTS {table}_user_isolation ON {table}")
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")

    op.execute("DROP POLICY IF EXISTS auth_sessions_owner_isolation ON auth_sessions")
    op.execute("ALTER TABLE auth_sessions NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE auth_sessions DISABLE ROW LEVEL SECURITY")

    op.execute("DROP POLICY IF EXISTS users_delete_self ON users")
    op.execute("DROP POLICY IF EXISTS users_update_delete_self ON users")
    op.execute("DROP POLICY IF EXISTS users_insert_register ON users")
    op.execute("DROP POLICY IF EXISTS users_select_self ON users")
    op.execute("ALTER TABLE users NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE users DISABLE ROW LEVEL SECURITY")

    tables = ("users", "auth_sessions", "audit_events", *USER_ID_TABLES, *OWNER_USER_ID_TABLES)
    op.execute(f"REVOKE SELECT, INSERT, UPDATE, DELETE ON {', '.join(tables)} FROM medusa_app")
    op.execute("REVOKE SELECT ON educational_resources, alembic_version FROM medusa_app")
