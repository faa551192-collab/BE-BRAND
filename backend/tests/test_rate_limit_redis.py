"""Redis rate-limit counters + honest in-memory fallback.

Proves: shared counters in Redis (fakeredis), hashed identifiers,
fallback to memory when Redis errors (with circuit breaker), memory
mode never touching Redis, and reset clearing Redis buckets.
No database needed — these are unit tests over app.security /
app.rate_limit_store (conftest still migrates the test DB).
"""

import fakeredis
import pytest

from app import rate_limit_store as store
from app.config import settings
from app.errors import ApiError
from app.security import (
    check_api_rate_limit,
    check_operation_rate_limit,
    clear_failed_logins,
    is_login_locked,
    record_failed_login,
    reset_api_rate_limits,
    reset_login_attempts,
    reset_operation_rate_limits,
)


@pytest.fixture
def fake_redis():
    client = fakeredis.FakeRedis(decode_responses=True)
    store.set_redis_client_for_tests(client)
    yield client
    store.set_redis_client_for_tests(None)
    reset_login_attempts()
    reset_operation_rate_limits()
    reset_api_rate_limits()


class BrokenRedis:
    """Every command fails, like a dead Redis."""

    def __init__(self):
        self.calls = 0

    def eval(self, *args, **kwargs):
        self.calls += 1
        raise ConnectionError("redis is down")

    def delete(self, *args, **kwargs):
        self.calls += 1
        raise ConnectionError("redis is down")

    def scan_iter(self, *args, **kwargs):
        self.calls += 1
        raise ConnectionError("redis is down")


def test_api_limit_counts_in_redis_and_blocks(fake_redis, monkeypatch):
    monkeypatch.setattr(settings, "api_rate_limit_per_minute", 3)
    reset_api_rate_limits()
    assert check_api_rate_limit("1.2.3.4") is None
    assert check_api_rate_limit("1.2.3.4") is None
    assert check_api_rate_limit("1.2.3.4") is None
    retry = check_api_rate_limit("1.2.3.4")
    assert retry is not None and retry >= 1
    # A different IP has its own bucket.
    assert check_api_rate_limit("5.6.7.8") is None
    assert store.rate_limit_backend_status() == "redis"
    # The raw IP never appears in the Redis keyspace (hashed).
    keys = [k for k in fake_redis.scan_iter(match="bebrand:rl:*")]
    assert keys and all("1.2.3.4" not in k for k in keys)


def test_login_lockout_counts_in_redis(fake_redis):
    reset_login_attempts()
    for _ in range(5):
        record_failed_login("victim@example.com")
    assert is_login_locked("victim@example.com", max_failures=5)
    assert not is_login_locked("other@example.com", max_failures=5)
    keys = [k for k in fake_redis.scan_iter(match="bebrand:rl:v1:login:*")]
    assert keys and all("victim@example.com" not in k for k in keys)
    clear_failed_logins("victim@example.com")
    assert not is_login_locked("victim@example.com", max_failures=5)


def test_operation_limit_counts_in_redis(fake_redis):
    reset_operation_rate_limits()
    for _ in range(60):
        check_operation_rate_limit("export_students", "user-1")
    with pytest.raises(ApiError) as excinfo:
        check_operation_rate_limit("export_students", "user-1")
    assert excinfo.value.status_code == 429
    # Other user / other operation unaffected.
    check_operation_rate_limit("export_students", "user-2")
    check_operation_rate_limit("import_students", "user-1")


def test_reset_clears_redis_buckets(fake_redis, monkeypatch):
    monkeypatch.setattr(settings, "api_rate_limit_per_minute", 1)
    reset_api_rate_limits()
    assert check_api_rate_limit("9.9.9.9") is None
    assert check_api_rate_limit("9.9.9.9") is not None
    reset_api_rate_limits()
    assert check_api_rate_limit("9.9.9.9") is None


def test_broken_redis_falls_back_to_memory_with_circuit_breaker(monkeypatch):
    broken = BrokenRedis()
    store.set_redis_client_for_tests(broken)
    try:
        monkeypatch.setattr(settings, "api_rate_limit_per_minute", 2)
        # First call tries Redis, fails, and is served by memory.
        assert check_api_rate_limit("2.2.2.2") is None
        assert store.rate_limit_backend_status() == "memory-fallback"
        calls_after_failure = broken.calls
        # Circuit breaker: later calls do not retry the dead Redis,
        # and the in-memory limit still applies.
        assert check_api_rate_limit("2.2.2.2") is None
        assert check_api_rate_limit("2.2.2.2") is not None
        assert broken.calls == calls_after_failure
        # Login lockout also keeps working from memory.
        for _ in range(5):
            record_failed_login("fallback@example.com")
        assert is_login_locked("fallback@example.com", max_failures=5)
    finally:
        store.set_redis_client_for_tests(None)
        reset_login_attempts()
        reset_api_rate_limits()


def test_memory_mode_never_touches_redis(monkeypatch):
    broken = BrokenRedis()
    store.set_redis_client_for_tests(broken)
    monkeypatch.setattr(settings, "rate_limit_backend", "memory")
    try:
        assert check_api_rate_limit("3.3.3.3") is None
        record_failed_login("mem@example.com")
        assert broken.calls == 0
        assert store.rate_limit_backend_status() == "memory"
    finally:
        store.set_redis_client_for_tests(None)
        reset_login_attempts()
        reset_api_rate_limits()
