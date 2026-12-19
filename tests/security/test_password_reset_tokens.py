"""The runtime role can read only its own reset rows and cannot write reset tokens directly."""

from pathlib import Path
import sys

import pytest
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from test_phase_one_api import auth_post, clients, register  # noqa: E402,F401


def scoped(connection, user_id):
    connection.execute(text("SELECT set_config('app.current_user_id', :id, true)"), {"id": user_id})


def test_reset_tokens_are_isolated_and_read_only_for_the_runtime_role(clients, app_engine):  # noqa: F811
    first, second, identity = clients
    owner, other = identity(), identity()
    owner_id = register(first, owner).json()["user"]["id"]
    other_id = register(second, other).json()["user"]["id"]
    assert auth_post(first, "password-reset/request", json={"email": owner["email"]}).status_code == 202

    with app_engine.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM password_reset_tokens")) == 0  # no user context
        scoped(connection, other_id)
        assert connection.scalar(text("SELECT count(*) FROM password_reset_tokens")) == 0
        scoped(connection, owner_id)
        assert connection.scalar(text("SELECT count(*) FROM password_reset_tokens")) == 1

    for statement in (
        "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) "
        "VALUES (:id, repeat('a', 64), now() + interval '10 minutes')",
        "UPDATE password_reset_tokens SET used_at = NULL, invalidated_reason = NULL WHERE user_id = :id",
        "DELETE FROM password_reset_tokens WHERE user_id = :id",
    ):
        with app_engine.connect() as connection:
            scoped(connection, owner_id)
            with pytest.raises(ProgrammingError):
                connection.execute(text(statement), {"id": owner_id})


def test_reset_policy_arguments_are_bounded(app_engine):
    with app_engine.connect() as connection:
        with pytest.raises(Exception):
            connection.execute(text("SELECT public.medusa_password_reset_issue('fictional@example.org', repeat('b', 64), 600, 3)"))
