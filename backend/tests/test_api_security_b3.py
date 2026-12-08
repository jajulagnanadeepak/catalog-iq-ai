"""WS-B3: rate limiting, security headers, docs gating, trimmed readiness."""

import importlib

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

import core.rate_limit as rl
from core.rate_limit import Limit, RateLimiter


# ---- limiter unit -----------------------------------------------------------

class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def test_sliding_window_allows_then_blocks_then_recovers():
    clock = Clock()
    limiter = RateLimiter(clock)
    limit = Limit("t", 3, 60)
    assert [limiter.hit(limit, "a") for _ in range(3)] == [None, None, None]
    wait = limiter.hit(limit, "a")
    assert wait == pytest.approx(60)
    clock.now += 30
    assert limiter.hit(limit, "a") == pytest.approx(30)
    clock.now += 30.01
    assert limiter.hit(limit, "a") is None


def test_keys_and_limits_are_independent():
    limiter = RateLimiter(Clock())
    a, b = Limit("a", 1, 60), Limit("b", 1, 60)
    assert limiter.hit(a, "ip1") is None
    assert limiter.hit(a, "ip1") is not None
    assert limiter.hit(a, "ip2") is None
    assert limiter.hit(b, "ip1") is None


# ---- route behaviour ---------------------------------------------------------

def small_app(limit):
    app = FastAPI()

    @app.get("/limited", dependencies=[Depends(rl.per_ip(limit))])
    async def limited():
        return {"ok": True}

    @app.get("/free")
    async def free():
        return {"ok": True}

    return TestClient(app)


def test_n_plus_one_request_gets_429_with_retry_after():
    client = small_app(Limit("route", 2, 60))
    assert client.get("/limited").status_code == 200
    assert client.get("/limited").status_code == 200
    r = client.get("/limited")
    assert r.status_code == 429
    assert r.json() == {"detail": "Too many requests. Please try again later."}
    assert 1 <= int(r.headers["Retry-After"]) <= 60
    assert client.get("/free").status_code == 200  # other routes unaffected


def test_forwarded_for_ignored_unless_trusted(monkeypatch):
    client = small_app(Limit("fwd", 1, 60))
    assert client.get("/limited", headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 200
    # Spoofed header does not grant a fresh bucket by default.
    assert client.get("/limited", headers={"X-Forwarded-For": "2.2.2.2"}).status_code == 429

    monkeypatch.setattr(rl.settings, "trust_proxy_headers", True)
    rl.limiter.reset()
    assert client.get("/limited", headers={"X-Forwarded-For": "3.3.3.3, 10.0.0.1"}).status_code == 200
    assert client.get("/limited", headers={"X-Forwarded-For": "4.4.4.4"}).status_code == 200
    assert client.get("/limited", headers={"X-Forwarded-For": "3.3.3.3"}).status_code == 429


def test_rate_limit_can_be_disabled(monkeypatch):
    monkeypatch.setattr(rl.settings, "rate_limit_enabled", False)
    client = small_app(Limit("off", 1, 60))
    assert all(client.get("/limited").status_code == 200 for _ in range(5))


def test_login_limited_per_email_across_ips(monkeypatch):
    from unittest.mock import AsyncMock, MagicMock

    from api.v1 import auth
    from dependencies import get_db

    users = MagicMock()
    users.find_one = AsyncMock(return_value=None)
    app = FastAPI()
    app.include_router(auth.router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: {"users": users}
    monkeypatch.setattr(rl.settings, "trust_proxy_headers", True)
    client = TestClient(app)

    body = {"email": "victim@example.com", "password": "WrongPassword123!"}
    codes = [
        client.post("/api/auth/login", json=body, headers={"X-Forwarded-For": f"10.0.0.{i}"}).status_code
        for i in range(rl.LOGIN_PER_EMAIL.max_requests + 1)
    ]
    assert codes[:-1] == [401] * rl.LOGIN_PER_EMAIL.max_requests
    assert codes[-1] == 429


def test_expensive_routes_carry_rate_limits():
    import main

    expected = {
        ("/api/auth/login", "POST"), ("/api/auth/signup", "POST"),
        ("/api/semantic-search", "POST"), ("/api/copilot/chat", "POST"),
        ("/api/visual-search", "POST"), ("/api/intent/event", "POST"),
    }
    client = TestClient(main.app)
    paths = client.get("/openapi.json").json()["paths"]
    for path, method in expected:
        assert method.lower() in paths[path], path

    # Exhaust the intent-event limit for one client: the next call is 429.
    rl.limiter.reset()
    for _ in range(rl.INTENT_EVENT_PER_IP.max_requests):
        rl.limiter.hit(rl.INTENT_EVENT_PER_IP, "testclient")
    r = client.post("/api/intent/event", json={"session_id": "s", "event_type": "view"})
    assert r.status_code == 429


# ---- headers, docs, readiness -----------------------------------------------

def test_security_headers_on_api_responses():
    import main

    r = TestClient(main.app).get("/health/live")
    for name in ("X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy",
                 "Content-Security-Policy", "Permissions-Policy"):
        assert name in r.headers
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert "Strict-Transport-Security" not in r.headers  # development


def test_auth_responses_are_not_cached():
    import main

    r = TestClient(main.app).post("/api/auth/login", json={"email": "bad"})
    assert r.headers["Cache-Control"] == "no-store"


@pytest.fixture
def production_main(monkeypatch):
    import config
    import main

    monkeypatch.setattr(config.settings, "app_env", "production")
    yield importlib.reload(main)
    monkeypatch.setattr(config.settings, "app_env", "test")
    importlib.reload(main)


def test_docs_disabled_and_hsts_in_production(production_main):
    client = TestClient(production_main.app)
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404
    assert "Strict-Transport-Security" in client.get("/health/live").headers


def test_ready_probe_is_trimmed_in_production(production_main, monkeypatch):
    class Engine:
        def status(self):
            return {"ready": False, "error": "C:/secret/path/index.faiss missing",
                    "vectors": 0, "model": "m", "product_ids": 0, "warning": None}

    def broken_db():
        raise RuntimeError("mongodb://user:pass@host")

    monkeypatch.setattr(production_main, "get_search_engine", lambda: Engine())
    monkeypatch.setattr(production_main, "get_database", broken_db)
    r = TestClient(production_main.app).get("/health/ready")
    assert r.status_code == 503
    assert r.json() == {
        "status": "not_ready",
        "version": production_main.app.version,
        "checks": {"mongodb": {"ok": False}, "semantic_search": {"ok": False}},
    }


def test_cors_preflight_is_explicit():
    import main

    client = TestClient(main.app)
    origin = main.settings.allowed_origins[0]
    ok = client.options("/api/auth/login", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
    })
    assert ok.status_code == 200
    assert ok.headers["access-control-allow-origin"] == origin
    assert "access-control-allow-credentials" not in ok.headers

    evil = client.options("/api/auth/login", headers={
        "Origin": "https://evil.example", "Access-Control-Request-Method": "POST",
    })
    assert "access-control-allow-origin" not in evil.headers

    bad_method = client.options("/api/auth/login", headers={
        "Origin": origin, "Access-Control-Request-Method": "DELETE",
    })
    assert bad_method.status_code == 400
