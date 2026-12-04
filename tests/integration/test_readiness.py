import asyncio
from pathlib import Path
import sys

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from app.main import SCHEMA_REVISION, app


def test_readiness_revision_matches_alembic_head():
    config_path = Path(__file__).resolve().parents[2] / "database" / "alembic.ini"
    migrations = ScriptDirectory.from_config(Config(str(config_path)))
    assert migrations.get_current_head() == SCHEMA_REVISION


def test_migrated_database_is_ready():
    options = {"loop_factory": asyncio.SelectorEventLoop} if sys.platform == "win32" else {}
    with TestClient(app, backend_options=options) as client:
        response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


def test_unavailable_database_returns_sanitized_error(monkeypatch):
    def unavailable():
        raise SQLAlchemyError("Private connection details")

    monkeypatch.setattr("app.main.AsyncSessionLocal", unavailable)
    with TestClient(app) as client:
        response = client.get("/api/v1/health")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "DATABASE_NOT_READY"
    assert "Private connection details" not in response.text
