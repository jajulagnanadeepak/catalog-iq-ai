"""WS-I: request IDs, generic 500s, timezone-aware timestamps."""

import logging

from fastapi import FastAPI
from fastapi.testclient import TestClient

from core.request_context import RequestIdMiddleware, unhandled_exception_handler


def make_app():
    app = FastAPI()
    app.add_middleware(RequestIdMiddleware)
    app.add_exception_handler(Exception, unhandled_exception_handler)

    @app.get("/ok")
    async def ok():
        return {"ok": True}

    @app.get("/boom")
    async def boom():
        raise RuntimeError("mongodb://user:secret@db/internal detail")

    return TestClient(app, raise_server_exceptions=False)


def test_every_response_has_a_request_id():
    client = make_app()
    first = client.get("/ok").headers["X-Request-ID"]
    second = client.get("/ok").headers["X-Request-ID"]
    assert len(first) == 32 and first != second


def test_safe_client_request_id_is_echoed_unsafe_is_replaced():
    client = make_app()
    assert client.get("/ok", headers={"X-Request-ID": "abc-123"}).headers["X-Request-ID"] == "abc-123"
    replaced = client.get("/ok", headers={"X-Request-ID": "bad id\r\n<script>"}).headers["X-Request-ID"]
    assert replaced != "bad id\r\n<script>" and len(replaced) == 32


def test_unhandled_error_is_generic_and_logged_with_id(caplog):
    client = make_app()
    with caplog.at_level(logging.ERROR, logger="catalogiq.errors"):
        r = client.get("/boom", headers={"X-Request-ID": "req-1"})
    assert r.status_code == 500
    assert r.json() == {"detail": "Internal server error.", "request_id": "req-1"}
    assert "secret" not in r.text
    assert r.headers["X-Request-ID"] == "req-1"
    record = next(rec for rec in caplog.records if rec.name == "catalogiq.errors")
    assert "req-1" in record.getMessage() and record.exc_info is not None


def test_main_app_wires_request_ids_and_handler():
    import main

    client = TestClient(main.app, raise_server_exceptions=False)
    assert "X-Request-ID" in client.get("/health/live").headers
    assert Exception in main.app.exception_handlers


def test_user_timestamps_are_timezone_aware():
    from models.user import UserInDB

    user = UserInDB(email="a@example.com", hashed_password="x")
    assert user.created_at.tzinfo is not None


# ---- WS-J J-1: structured logging --------------------------------------------

def test_access_log_has_method_path_status_latency_and_no_query(caplog):
    client = make_app()
    with caplog.at_level(logging.INFO, logger="catalogiq.access"):
        client.get("/ok?email=secret@example.com", headers={"X-Request-ID": "r-9"})
    rec = next(r for r in caplog.records if r.name == "catalogiq.access")
    assert (rec.method, rec.path, rec.status) == ("GET", "/ok", 200)
    assert rec.duration_ms >= 0
    assert "secret" not in rec.getMessage()


def test_json_formatter_includes_request_id_and_fields():
    import json

    from core.logging_config import JsonFormatter, RequestIdFilter
    from core.request_context import request_id_var

    token = request_id_var.set("abc")
    try:
        record = logging.LogRecord("catalogiq.access", logging.INFO, __file__, 1, "GET /x 200", None, None)
        record.method, record.path, record.status, record.duration_ms = "GET", "/x", 200, 1.5
        RequestIdFilter().filter(record)
        entry = json.loads(JsonFormatter().format(record))
    finally:
        request_id_var.reset(token)
    assert entry["request_id"] == "abc" and entry["status"] == 200 and entry["level"] == "INFO"


def test_failed_request_is_access_logged_as_500(caplog):
    client = make_app()
    with caplog.at_level(logging.INFO, logger="catalogiq.access"):
        client.get("/boom")
    assert any(r.name == "catalogiq.access" and r.status == 500 for r in caplog.records)
