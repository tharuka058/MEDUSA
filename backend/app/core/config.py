"""Centralized application settings loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from secrets import token_urlsafe
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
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
    jwt_algorithm: str = "HS256"
    jwt_secret_key: str = ""
    jwt_private_key_pem: str = ""
    jwt_public_key_pem: str = ""
    jwt_issuer: str = "medusa"
    jwt_audience: str = "medusa-web"
    access_token_expire_minutes: int = Field(default=15, ge=1, le=15)
    refresh_token_expire_days: int = Field(default=7, ge=1, le=30)
    ai_external_enabled: bool = False
    ai_openai_model: str = Field(default="", max_length=64, pattern=r"^[A-Za-z0-9._:-]*$")
    openai_api_key: SecretStr = SecretStr("")

    database_url: str = "postgresql+psycopg://medusa_app@127.0.0.1:55432/medusa"
    migrator_database_url: str = "postgresql+psycopg://medusa_migrator@127.0.0.1:55432/medusa"
    medusa_db_host: str | None = None
    medusa_db_name: str = "medusa"
    medusa_db_user: str | None = None
    medusa_db_password: str | None = None

    @property
    def allowed_origins(self) -> list[str]:
        return [value.strip() for value in self.cors_origins.split(",") if value.strip()]

    @property
    def secure_cookie(self) -> bool:
        return self.app_env != "development" or all(
            urlsplit(origin).scheme == "https" for origin in self.allowed_origins
        )

    @property
    def signing_key(self) -> str:
        return self.jwt_secret_key if self.jwt_algorithm == "HS256" else self.jwt_private_key_pem

    @property
    def verification_key(self) -> str:
        return self.jwt_secret_key if self.jwt_algorithm == "HS256" else self.jwt_public_key_pem

    @model_validator(mode="after")
    def validate_security(self):
        origins = self.allowed_origins
        if not origins:
            raise ValueError("Set explicit CORS origins")
        for origin in origins:
            parsed = urlsplit(origin)
            if (parsed.scheme not in {"http", "https"} or not parsed.hostname
                or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment
                or "*" in origin):
                raise ValueError("CORS origins must be explicit HTTP origins")
            if parsed.scheme == "http" and (
                self.app_env != "development" or parsed.hostname not in {"localhost", "127.0.0.1", "::1"}
            ):
                raise ValueError("Plain HTTP is restricted to loopback development origins")
        if self.jwt_algorithm == "HS256" and self.app_env == "development":
            if len(self.jwt_secret_key) < 32 or self.jwt_secret_key.startswith("replace-with-"):
                self.jwt_secret_key = token_urlsafe(48)
        elif self.jwt_algorithm != "EdDSA" or not (self.jwt_private_key_pem and self.jwt_public_key_pem):
            raise ValueError("Configure EdDSA signing and verification keys outside development")
        return self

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
