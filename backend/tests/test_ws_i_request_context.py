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
