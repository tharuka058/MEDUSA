"""Centralized application settings loaded from environment variables."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

ROOT_DIR = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Configuration for MEDUSA backend and database connectivity."""

    app_name: str = "MEDUSA"
    app_env: str = "development"
    app_debug: bool = True

    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173"

    database_url: str = "postgresql+psycopg://medusa_app@127.0.0.1:55432/medusa"
    migrator_database_url: str = "postgresql+psycopg://medusa_migrator@127.0.0.1:55432/medusa"
    medusa_db_host: str | None = None
    medusa_db_name: str = "medusa"
    medusa_db_user: str | None = None
    medusa_db_password: str | None = None

    def connection_url(self, *, migration: bool = False) -> str | URL:
        if self.medusa_db_host:
            return URL.create(
                "postgresql+psycopg",
                username=self.medusa_db_user,
                password=self.medusa_db_password,
                host=self.medusa_db_host,
                database=self.medusa_db_name,
            )
        return self.migrator_database_url if migration else self.database_url

    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
