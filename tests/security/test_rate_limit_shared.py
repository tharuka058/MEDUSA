"""Shared rate limits: one budget across workers, no raw client keys stored, and safe fallback."""

import asyncio
import logging
import os
from uuid import uuid4

import pytest

from app.core import rate_limit
from app.core.config import Settings, get_settings

REDIS_URL = os.environ.get("MEDUSA_TEST_REDIS_URL", "")
needs_redis = pytest.mark.skipif(not REDIS_URL, reason="Set MEDUSA_TEST_REDIS_URL to run against Redis")
BASE = {"app_env": "development", "cors_origins": "http://localhost:5173", "jwt_secret_key": "f" * 48}
KEY_SECRET = "fictional-rate-limit-key-0123456789abcdef"


def run(coroutine):
    return asyncio.run(coroutine)


def test_memory_limiter_window_and_retry_after():
    now = [1000.0]
    limiter = rate_limit.MemoryLimiter(clock=lambda: now[0])
    assert run(limiter.hit("login", "a", 2, 60)) is None
    assert run(limiter.hit("login", "a", 2, 60)) is None
    assert run(limiter.hit("login", "a", 2, 60)) == 60
    assert run(limiter.hit("login", "b", 2, 60)) is None
    now[0] += 61
    assert run(limiter.hit("login", "a", 2, 60)) is None


def test_memory_limiter_is_bounded():
    limiter = rate_limit.MemoryLimiter(max_keys=3)
    for key in "abc":
        assert run(limiter.hit("x", key, 5, 60)) is None
    assert run(limiter.hit("x", "d", 5, 60)) == 60


def test_keys_are_keyed_digests_not_addresses():
    digest = rate_limit.key_digest(b"k" * 32, "auth.login", "203.0.113.9")
    assert "203" not in digest and len(digest) == 32
    assert digest != rate_limit.key_digest(b"j" * 32, "auth.login", "203.0.113.9")
    assert digest != rate_limit.key_digest(b"k" * 32, "auth.register", "203.0.113.9")


@pytest.mark.parametrize("overrides, message", [
    ({"web_concurrency": 2}, "RATE_LIMIT_BACKEND=redis"),
    ({"rate_limit_backend": "redis", "redis_url": "http://redis", "rate_limit_key_secret": KEY_SECRET}, "REDIS_URL"),
    ({"rate_limit_backend": "redis", "redis_url": "redis://redis:6379/0"}, "RATE_LIMIT_KEY_SECRET"),
])
def test_settings_refuse_unsafe_limiter_configuration(overrides, message):
    with pytest.raises(ValueError, match=message):
        Settings(**BASE, **overrides)


def test_production_redis_needs_a_password_and_errors_do_not_echo_secrets(monkeypatch):
    with pytest.raises(ValueError, match="password"):
        Settings(app_env="production", cors_origins="https://medusa.example", mail_provider="disabled",
                 jwt_algorithm="EdDSA", jwt_private_key_pem="fictional", jwt_public_key_pem="fictional",
                 rate_limit_backend="redis", redis_url="redis://redis:6379/0", rate_limit_key_secret=KEY_SECRET)
    secret = "fictional-smtp-password-should-not-appear"
    monkeypatch.setenv("SMTP_PASSWORD", secret)
    monkeypatch.setenv("WEB_CONCURRENCY", "4")
    get_settings.cache_clear()
    try:
        with pytest.raises(RuntimeError) as failure:
            get_settings()
    finally:
        get_settings.cache_clear()
    assert "RATE_LIMIT_BACKEND=redis" in str(failure.value)
    assert secret not in str(failure.value)


def test_jwt_keys_can_come_from_secret_files(tmp_path):
    private, public = tmp_path / "private.pem", tmp_path / "public.pem"
    private.write_text("fictional private pem", encoding="ascii")
    public.write_text("fictional public pem", encoding="ascii")
    settings = Settings(app_env="production", cors_origins="https://medusa.example", mail_provider="disabled",
                        jwt_algorithm="EdDSA", jwt_private_key_file=str(private), jwt_public_key_file=str(public))
    assert settings.signing_key == "fictional private pem"
    with pytest.raises(ValueError, match="could not be read"):
        Settings(**BASE, jwt_private_key_file=str(tmp_path / "missing.pem"))


class Unreachable:
    def register_script(self, _source):
        async def fail(**_kwargs):
            raise ConnectionError("redis://:fictional-secret@10.0.0.9 refused")
        return fail


def test_unreachable_redis_falls_back_to_local_limits_and_logs_nothing_identifying(caplog):
    limiter = rate_limit.RedisLimiter(Unreachable())
    with caplog.at_level(logging.WARNING, logger="medusa.rate_limit"):
        results = [run(limiter.hit("auth.login", "client-digest", 2, 60)) for _ in range(3)]
    assert results[:2] == [None, None] and results[2] is not None
    assert len(caplog.records) == 1
    assert "client-digest" not in caplog.text and "fictional-secret" not in caplog.text


@needs_redis
def test_two_workers_share_one_budget_and_store_only_digests():
    from redis.asyncio import Redis

    bucket = f"test.{uuid4().hex}"
    address = "198.51.100.23"
    key = rate_limit.key_digest(KEY_SECRET.encode(), bucket, address)

    async def scenario():
        clients = [Redis.from_url(REDIS_URL), Redis.from_url(REDIS_URL)]
        workers = [rate_limit.RedisLimiter(client) for client in clients]
        try:
            results = [await workers[index % 2].hit(bucket, key, 4, 30) for index in range(6)]
            stored = [name.decode() async for name in clients[0].scan_iter(match=f"medusa:rl:{bucket}:*")]
            ttl = await clients[0].ttl(stored[0])
            other = await workers[0].hit(bucket, rate_limit.key_digest(KEY_SECRET.encode(), bucket, "198.51.100.24"), 4, 30)
            await clients[0].delete(*[name async for name in clients[0].scan_iter(match=f"medusa:rl:{bucket}:*")])
            return results, stored, ttl, other
        finally:
            for client in clients:
                await client.aclose()

    results, stored, ttl, other = run(scenario())
    # Six requests alternating between two workers: the shared budget of four stops the fifth.
    assert results[:4] == [None] * 4
    assert all(isinstance(wait, int) and 1 <= wait <= 30 for wait in results[4:])
    assert other is None
    assert stored == [f"medusa:rl:{bucket}:{key}"]
    assert address not in stored[0]
    assert 0 < ttl <= 31


@needs_redis
def test_concurrent_requests_never_exceed_the_shared_limit():
    from redis.asyncio import Redis

    bucket = f"test.{uuid4().hex}"

    async def scenario():
        clients = [Redis.from_url(REDIS_URL) for _ in range(4)]
        workers = [rate_limit.RedisLimiter(client) for client in clients]
        try:
            results = await asyncio.gather(*[workers[index % 4].hit(bucket, "digest", 10, 30) for index in range(40)])
            await clients[0].delete(f"medusa:rl:{bucket}:digest")
            return results
        finally:
            for client in clients:
                await client.aclose()

    results = run(scenario())
    assert sum(result is None for result in results) == 10
