"""Shared Pytest fixtures for MEDUSA database schema and RLS security verification."""

import os
from pathlib import Path
import sys

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402


@pytest.fixture(scope="session")
def migrator_engine() -> Engine:
    """Privileged migrator engine used strictly for schema verification and test setup."""
    url = os.getenv("MIGRATOR_DATABASE_URL") or get_settings().migrator_database_url
    engine = create_engine(url, pool_pre_ping=True)
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    yield engine
    engine.dispose()


@pytest.fixture(scope="session")
def app_engine() -> Engine:
    """Restricted medusa_app runtime engine subject to PostgreSQL FORCE ROW LEVEL SECURITY."""
    url = os.getenv("DATABASE_URL") or get_settings().database_url
    engine = create_engine(url, pool_pre_ping=True)
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    yield engine
    engine.dispose()
