"""WS-E3.36-S2: deprecation safeguards on the legacy POST /api/search.

The real app is exercised without running its lifespan; get_db is overridden
with a local fake, so nothing connects to MongoDB. Response bodies are compared
with a reference app that mounts the same handler on a plain APIRoute, i.e.
exactly how the route behaved before the safeguards.
"""

import copy
import logging

import httpx
import pytest
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient

import main
from api.v1 import search as legacy
from dependencies import get_db

DEPRECATION = "@1795988368"
LINK = '</api/semantic-search>; rel="successor-version"'
DEPRECATION_HEADERS = ("deprecation", "link", "sunset")

SENTINEL_QUERY = "sentinel-query-7f3a"
SENTINEL_AUTH = "Bearer sentinel-auth-9c1d"
SENTINEL_UA = "sentinel-agent/4.2"
SENTINEL_IP = "203.0.113.77"
SENTINEL_QS = "sentinel-qs-5b2e"


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, length=None):
        return copy.deepcopy(self._docs)


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs

    def find(self, query, *args):
        return FakeCursor(self.docs)


def product(pid, name, price=50.0, rating=4.0):
    return {
        "_id": pid,
        "name": name,
        "brand": "Brand",
        "category": "Outerwear",
        "price": price,
        "rating": rating,
        "reviews": 10,
        "image": "https://example.invalid/x.jpg",
        "description": f"{name} description",
        "tags": [],
    }


DOCS = [product("p-001", "Rain Coat"), product("p-002", "Wool Scarf", price=20.0)]


def fake_db(docs=DOCS):
    return {"products": FakeCollection(list(docs))}


@pytest.fixture
def client():
    main.app.dependency_overrides[get_db] = lambda: fake_db()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(get_db, None)


@pytest.fixture
def reference_client():
    """The same handler on a plain APIRoute: the pre-safeguard behaviour."""
    router = APIRouter()
    router.add_api_route("/api/search", legacy.search_products, methods=["POST"])
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = lambda: fake_db()
    return TestClient(app)


@pytest.fixture
def records(caplog):
    caplog.set_level(logging.INFO, logger="catalogiq.deprecation")

    def deprecation_records():
        return [r for r in caplog.records if r.name == "catalogiq.deprecation"]

    return deprecation_records


def assert_deprecation_headers(response):
    assert response.headers["deprecation"] == DEPRECATION
    assert response.headers["link"] == LINK
    assert "sunset" not in response.headers


# ---------------------------------------------------------------------------
# Headers
# ---------------------------------------------------------------------------

def test_success_carries_deprecation_headers_and_unchanged_body(client, reference_client):
    payload = {"query": "coat"}

    response = client.post("/api/search", json=payload)
    reference = reference_client.post("/api/search", json=payload)

    assert response.status_code == 200
    assert_deprecation_headers(response)
    assert response.json() == reference.json()
    assert response.json()["items"][0]["id"] == "p-001"


def test_link_header_names_the_semantic_search_successor(client):
    link = client.post("/api/search", json={"query": "coat"}).headers["link"]

    target, _, params = link.partition(";")
    assert target.strip() == "</api/semantic-search>"
    assert params.strip() == 'rel="successor-version"'
    # The successor is a real route on the app.
    assert "/api/semantic-search" in {route.path for route in main.app.routes}


@pytest.mark.parametrize(
    "kwargs",
    [
        {"json": {}},  # missing required query
        {"json": {"query": "coat", "page": "first"}},  # wrong type
        {"content": b"{not json", "headers": {"content-type": "application/json"}},
    ],
)
def test_validation_error_keeps_body_and_carries_headers(client, reference_client, kwargs):
    response = client.post("/api/search", **kwargs)
    reference = reference_client.post("/api/search", **kwargs)

    assert response.status_code == reference.status_code == 422
    assert response.json() == reference.json()
    assert response.headers["content-type"] == reference.headers["content-type"]
    assert_deprecation_headers(response)


def test_http_exception_keeps_status_body_and_existing_headers():
    async def boom():
        raise HTTPException(status_code=404, detail="gone", headers={"X-Existing": "1"})

    def build(route_class):
        router = APIRouter(route_class=route_class)
        router.add_api_route("/x", boom, methods=["POST"])
        app = FastAPI()
        app.include_router(router)
        return TestClient(app)

    response = build(legacy.DeprecatedRoute).post("/x")
    reference = build(APIRouter().route_class).post("/x")

    assert response.status_code == reference.status_code == 404
    assert response.json() == reference.json() == {"detail": "gone"}
    assert response.headers["x-existing"] == "1"
    assert_deprecation_headers(response)


def test_sunset_is_not_emitted_while_no_date_is_approved(client):
    assert legacy.SUNSET is None
    response = client.post("/api/search", json={"query": "coat"})
    assert "sunset" not in response.headers


def test_unhandled_error_is_logged_but_has_no_headers(records):
    # Documented limitation: unhandled exceptions become a 500 outside the
    # route, so that response carries no deprecation headers.
    broken = product("p-003", "No Price")
    del broken["price"]
    main.app.dependency_overrides[get_db] = lambda: fake_db([broken, *DOCS])
    try:
        client = TestClient(main.app, raise_server_exceptions=False)
        response = client.post("/api/search", json={"query": "x", "sort": "price-asc"})
    finally:
        main.app.dependency_overrides.pop(get_db, None)

    assert response.status_code == 500
    assert "deprecation" not in response.headers
    assert [r.status_code for r in records()] == [500]


# ---------------------------------------------------------------------------
# Scope: no leakage to other routes
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "method, path, kwargs, status",
    [
        ("get", "/health", {}, 200),
        ("get", "/api/products", {"params": {"pageSize": 0}}, 422),
        ("post", "/api/semantic-search", {"json": {"query": ""}}, 422),
        ("post", "/api/intent/event", {"json": {}}, 422),
    ],
)
def test_other_routes_get_no_deprecation_headers(client, records, method, path, kwargs, status):
    response = getattr(client, method)(path, **kwargs)

    assert response.status_code == status
    for header in DEPRECATION_HEADERS:
        assert header not in response.headers
    assert records() == []


def test_only_the_legacy_route_uses_the_deprecated_route_class():
    deprecated = [
        route.path for route in main.app.routes if isinstance(route, legacy.DeprecatedRoute)
    ]
    assert deprecated == ["/api/search"]


def test_openapi_documents_headers_only_on_legacy_search():
    spec = main.app.openapi()

    responses = spec["paths"]["/api/search"]["post"]["responses"]
    for status in ("200", "422"):
        assert set(responses[status]["headers"]) == {"Deprecation", "Link"}
    assert responses["422"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/HTTPValidationError"
    }

    for path, operations in spec["paths"].items():
        if path == "/api/search":
            continue
        for operation in operations.values():
            for response in operation["responses"].values():
                assert "headers" not in response, path


# ---------------------------------------------------------------------------
# Logging and privacy
# ---------------------------------------------------------------------------

def test_one_log_event_per_call_with_allowlisted_fields(client, records):
    client.post("/api/search", json={"query": "coat"})
    client.post("/api/search", json={})

    logged = records()
    assert len(logged) == 2
    for record, status in zip(logged, (200, 422)):
        assert record.event == "deprecated_endpoint_called"
        assert record.method == "POST"
        assert record.path == "/api/search"
        assert record.status_code == status
        assert record.getMessage() == (
            f"deprecated_endpoint_called method=POST path=/api/search status={status}"
        )


async def test_log_contains_no_body_query_auth_ip_or_user_agent(records):
    main.app.dependency_overrides[get_db] = lambda: fake_db()
    transport = httpx.ASGITransport(app=main.app, client=(SENTINEL_IP, 50123))
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            ok = await client.post(
                f"/api/search?token={SENTINEL_QS}",
                json={"query": SENTINEL_QUERY},
                headers={
                    "Authorization": SENTINEL_AUTH,
                    "User-Agent": SENTINEL_UA,
                    "Cookie": f"session={SENTINEL_QS}",
                },
            )
            invalid = await client.post(
                "/api/search",
                json={"query": SENTINEL_QUERY, "page": "first"},
                headers={"Authorization": SENTINEL_AUTH, "User-Agent": SENTINEL_UA},
            )
    finally:
        main.app.dependency_overrides.pop(get_db, None)

    assert ok.status_code == 200
    assert invalid.status_code == 422

    logged = records()
    assert len(logged) == 2
    for record in logged:
        captured = record.getMessage() + " " + " ".join(map(str, vars(record).values()))
        for sentinel in (SENTINEL_QUERY, SENTINEL_AUTH, "sentinel-auth", SENTINEL_UA,
                         SENTINEL_IP, SENTINEL_QS):
            assert sentinel not in captured
