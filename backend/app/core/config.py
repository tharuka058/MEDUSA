"""Centralized application settings loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from secrets import token_urlsafe
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, ValidationError, model_validator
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
    # Multi-line PEM keys are easier to supply as mounted secret files than as env values.
    jwt_private_key_file: str = ""
    jwt_public_key_file: str = ""
    jwt_issuer: str = "medusa"
    jwt_audience: str = "medusa-web"
    access_token_expire_minutes: int = Field(default=15, ge=1, le=15)
    refresh_token_expire_days: int = Field(default=7, ge=1, le=30)
    ai_external_enabled: bool = False
    ai_openai_model: str = Field(default="", max_length=64, pattern=r"^[A-Za-z0-9._:-]*$")
    openai_api_key: SecretStr = SecretStr("")

    # Account email (password reset). Console prints messages and is for development only.
    mail_provider: Literal["console", "smtp", "file", "disabled"] = "console"
    mail_outbox_dir: str = "/tmp/medusa-mail-outbox"
    mail_product_name: str = Field(default="MEDUSA", min_length=1, max_length=40)
    smtp_host: str = ""
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str = ""
    smtp_password: SecretStr = SecretStr("")
    smtp_from: str = ""
    smtp_security: Literal["starttls", "ssl"] = "starttls"
    smtp_timeout_seconds: int = Field(default=10, ge=1, le=60)
    public_app_url: str = ""
    password_reset_ttl_minutes: int = Field(default=30, ge=5, le=60)
    password_reset_hourly_limit: int = Field(default=3, ge=1, le=10)

    # Request limits. "memory" is per worker; use "redis" whenever more than one worker runs.
    rate_limit_backend: Literal["memory", "redis"] = "memory"
    redis_url: SecretStr = SecretStr("")
    rate_limit_key_secret: SecretStr = SecretStr("")
    web_concurrency: int = Field(default=1, ge=1, le=64)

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
    def app_url(self) -> str:
        """Origin used to build links in account email; defaults to the first allowed origin."""
        return (self.public_app_url or self.allowed_origins[0]).rstrip("/")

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
        if self.mail_provider in {"console", "file"} and self.app_env != "development":
            raise ValueError("The console and file mail providers are restricted to development; configure SMTP or disable mail")
        if self.mail_provider == "smtp" and not (self.smtp_host and self.smtp_from):
            raise ValueError("Set SMTP_HOST and SMTP_FROM for the SMTP mail provider")
        if self.public_app_url:
            link = urlsplit(self.public_app_url)
            if (link.scheme not in {"http", "https"} or not link.hostname or link.username or link.password
                    or link.path not in {"", "/"} or link.query or link.fragment):
                raise ValueError("PUBLIC_APP_URL must be an absolute origin")
            if link.scheme != "https" and self.app_env != "development":
                raise ValueError("PUBLIC_APP_URL must use HTTPS outside development")
        if self.web_concurrency > 1 and self.rate_limit_backend != "redis":
            raise ValueError("Use RATE_LIMIT_BACKEND=redis when WEB_CONCURRENCY is above 1")
        if self.rate_limit_backend == "redis":
            redis = urlsplit(self.redis_url.get_secret_value())
            if redis.scheme not in {"redis", "rediss"} or not redis.hostname:
                raise ValueError("Set REDIS_URL to a redis:// or rediss:// URL")
            if self.app_env != "development" and not redis.password:
                raise ValueError("REDIS_URL needs a password outside development")
            if len(self.rate_limit_key_secret.get_secret_value()) < 32:
                raise ValueError("Set RATE_LIMIT_KEY_SECRET (32+ characters) for shared rate limits")
        for field in ("jwt_private_key", "jwt_public_key"):
            path = getattr(self, f"{field}_file")
            if path:
                try:
                    setattr(self, f"{field}_pem", Path(path).read_text(encoding="ascii"))
                except (OSError, UnicodeDecodeError):
                    raise ValueError("A JWT key file could not be read") from None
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
    try:
        return Settings()
    except ValidationError as error:
        # Pydantic's default message repeats the input, which here includes secrets from the
        # environment. Report only the rule that failed.
        problems = "; ".join(str(item.get("msg", "invalid value")) for item in error.errors(include_input=False))
        raise RuntimeError(f"Invalid MEDUSA configuration: {problems}") from None
