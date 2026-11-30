"""WS-B2: runtime modules log through `logging`, never `print()`, and the
stylist never logs the user's request.

The print() scan covers modules loaded by the API at runtime. Command-line
tools (scripts/, eval/, database/seed.py, database/import_hm_catalog.py,
create_hm_embeddings.py) print their reports on purpose and are excluded.
"""

import ast
import logging
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from dependencies import get_db
from routes import stylist
from services.exchange_rate_service import ExchangeRateService

BACKEND = Path(__file__).resolve().parents[1]

RUNTIME_FILES = sorted(
    [
        *(BACKEND / name for name in ("main.py", "config.py", "dependencies.py", "search.py")),
        BACKEND / "database" / "connection.py",
        *(
            path
            for package in ("api", "routes", "ai", "services", "utils", "models")
            for path in (BACKEND / package).rglob("*.py")
        ),
    ]
)


def print_calls(path: Path) -> list[int]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    return [
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "print"
    ]


def test_runtime_file_list_is_not_empty():
    assert len(RUNTIME_FILES) > 20


@pytest.mark.parametrize("path", RUNTIME_FILES, ids=lambda p: p.relative_to(BACKEND).as_posix())
def test_runtime_module_has_no_print_calls(path):
    assert print_calls(path) == []


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, length=None):
        return list(self._docs)


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs

    def find(self, *args, **kwargs):
        return FakeCursor(self.docs)


def stylist_item(pid, category, price):
    return {"_id": pid, "name": f"Item {pid}", "category": category, "price": price,
            "rating": 4.0, "colors": [], "tags": [], "description": ""}


def test_stylist_does_not_print_or_log_the_request(caplog, capsys):
    docs = [stylist_item("t", "Tops", 50), stylist_item("p", "Trousers", 60),
            stylist_item("f", "Footwear", 70)]
    app = FastAPI()
    app.include_router(stylist.router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: {"products": FakeCollection(docs)}

    marker = "PRIVATE-NOTE-7f3a"
    with caplog.at_level(logging.DEBUG):
        response = TestClient(app).post(
            "/api/stylist",
            json={"occasion": "Work", "bodyType": "Pear", "budget": 500, "notes": marker},
        )

    assert response.status_code == 200
    assert capsys.readouterr().out == ""
    assert marker not in caplog.text
    assert "Pear" not in caplog.text
    stylist_records = [r for r in caplog.records if r.name == "catalogiq.stylist"]
    assert [r.getMessage() for r in stylist_records] == ["Stylist ranked 3 in-budget products"]


async def test_exchange_rate_failure_is_logged_as_a_warning(monkeypatch, caplog, capsys):
    def handler(request):
        return httpx.Response(500)

    real_client = httpx.AsyncClient

    def fake_client(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", fake_client)

    with caplog.at_level(logging.WARNING, logger="catalogiq.exchange_rates"):
        with pytest.raises(RuntimeError):
            await ExchangeRateService().get_rates()

    assert capsys.readouterr().out == ""
    records = [r for r in caplog.records if r.name == "catalogiq.exchange_rates"]
    assert len(records) == 1
    assert records[0].levelno == logging.WARNING
    assert records[0].getMessage().startswith("Exchange-rate request failed: HTTPStatusError")
