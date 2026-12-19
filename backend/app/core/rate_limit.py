"""Sliding-window request limits shared by every API worker when Redis is configured.

Keys are HMAC digests, so neither the in-memory table nor Redis ever holds a raw IP address
or session id. When Redis cannot be reached the limiter falls back to per-worker memory
rather than letting requests through unlimited, and logs that it did so without the key.
"""

import hashlib
import hmac
import logging
from collections import deque
from math import ceil
from secrets import token_urlsafe
from threading import Lock
from time import monotonic
from typing import Callable, Protocol
from uuid import uuid4

from app.core.config import Settings, get_settings
from app.core.errors import ApiError

log = logging.getLogger("medusa.rate_limit")
MAX_KEYS = 20_000


class Limiter(Protocol):
    name: str

    async def hit(self, bucket: str, key: str, limit: int, window: int) -> int | None:
        """Record one request. Return None when allowed, otherwise the seconds to wait."""


def key_digest(secret: bytes, bucket: str, key: str) -> str:
    return hmac.new(secret, f"{bucket}\x00{key}".encode(), hashlib.sha256).hexdigest()[:32]


class MemoryLimiter:
    """Per-process limits. Correct for one worker; each extra worker multiplies the allowance."""

    name = "memory"

    def __init__(self, clock: Callable[[], float] = monotonic, max_keys: int = MAX_KEYS):
        self.clock = clock
        self.max_keys = max_keys
        self.history: dict[str, deque[float]] = {}
        self.lock = Lock()
        self.last_cleanup = 0.0

    async def hit(self, bucket: str, key: str, limit: int, window: int) -> int | None:
        slot = f"{bucket}:{key}"
        with self.lock:
            current = self.clock()
            cutoff = current - window
            if current - self.last_cleanup >= 60:
                for stale in [name for name, entries in self.history.items() if entries[-1] <= current - 3600]:
                    del self.history[stale]
                self.last_cleanup = current
            if slot not in self.history and len(self.history) >= self.max_keys:
                return window
            entries = self.history.setdefault(slot, deque())
            while entries and entries[0] <= cutoff:
                entries.popleft()
            if len(entries) >= limit:
                return max(1, ceil(entries[0] - cutoff))
            entries.append(current)
            return None


# Atomic sliding window: drop old entries, count, then add this request only if allowed.
SLIDING_WINDOW = """
local clock = redis.call('TIME')
local now = tonumber(clock[1]) + tonumber(clock[2]) / 1000000
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= limit then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return math.max(1, math.ceil(tonumber(oldest[2]) + window - now))
end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('EXPIRE', KEYS[1], math.ceil(window) + 1)
return 0
"""


class RedisLimiter:
    """Limits shared across workers and hosts through one Redis instance."""

    name = "redis"

    def __init__(self, client, fallback: MemoryLimiter | None = None, prefix: str = "medusa:rl"):
        self.client = client
        self.script = client.register_script(SLIDING_WINDOW)
        self.fallback = fallback or MemoryLimiter()
        self.prefix = prefix
        self.degraded = False

    async def hit(self, bucket: str, key: str, limit: int, window: int) -> int | None:
        try:
            wait = int(await self.script(keys=[f"{self.prefix}:{bucket}:{key}"],
                                         args=[window, limit, uuid4().hex]))
        except Exception:
            if not self.degraded:
                # No key, address or exception text: the message must be safe to ship to log storage.
                log.error("Shared rate limiter unavailable; using per-worker limits")
                self.degraded = True
            return await self.fallback.hit(bucket, key, limit, window)
        if self.degraded:
            log.warning("Shared rate limiter restored")
            self.degraded = False
        return wait or None


def limiter_from_settings(settings: Settings) -> Limiter:
    if settings.rate_limit_backend == "redis":
        from redis.asyncio import Redis

        client = Redis.from_url(settings.redis_url.get_secret_value(), socket_timeout=0.5,
                                socket_connect_timeout=0.5, health_check_interval=30)
        return RedisLimiter(client)
    return MemoryLimiter()


def _secret(settings: Settings) -> bytes:
    # Shared limits need a shared key (the settings require it with Redis). Per-worker memory
    # limits can use a key that exists only in this process.
    material = settings.rate_limit_key_secret.get_secret_value() or token_urlsafe(32)
    return hashlib.sha256(b"medusa-rate-limit\x00" + material.encode()).digest()


settings = get_settings()
limiter: Limiter = limiter_from_settings(settings)
secret = _secret(settings)


async def enforce(bucket: str, key: str, limit: int, window: int = 60, message: str = "Too many requests. Try again shortly."):
    wait = await limiter.hit(bucket, key_digest(secret, bucket, key), limit, window)
    if wait is not None:
        raise ApiError(429, "RATE_LIMITED", message, {"Retry-After": str(wait)})
