"""WS-E3.36-S6: the legacy POST /api/search is retired.

api/v1/search.py (route and deprecation safeguards), services/search_service.py
and the SearchPayload schema are removed. The successor is
POST /api/semantic-search (routes/semantic_search.py), which must stay
registered. The app is exercised without running its lifespan, so nothing
connects to MongoDB or loads the search index.
"""

import importlib.util
import re
import subprocess
from pathlib import Path

from fastapi.testclient import TestClient

import main
import models.schemas as schema_models

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
THIS_TEST = "backend/tests/test_legacy_search_retired.py"

# Whole-word, backend Python files only: the frontend TypeScript SearchPayload
# (which posts to /semantic-search) and the historical CATALOGIQ_*.md reviews
# are out of scope.
PATTERN = (
    r"SearchService|search_service|SearchPayload|api[./]v1[./]search"
    r"|DeprecatedRoute|catalogiq\.deprecation|deprecated_endpoint_called"
)


def test_retired_modules_are_absent():
    assert not (BACKEND_DIR / "api" / "v1" / "search.py").exists()
    assert not (BACKEND_DIR / "services" / "search_service.py").exists()
    assert importlib.util.find_spec("api.v1.search") is None
    assert importlib.util.find_spec("services.search_service") is None


def test_search_payload_is_not_defined():
    assert not hasattr(schema_models, "SearchPayload")


def test_legacy_route_is_not_registered_and_successor_is():
    # FastAPI >= 0.16x nests included routers; use the public OpenAPI paths.
    routes = {
        (path, method.upper())
        for path, ops in main.app.openapi()["paths"].items()
        for method in ops
    }

    assert not any(path == "/api/search" for path, _ in routes)
    assert ("/api/semantic-search", "POST") in routes


def test_openapi_has_no_legacy_search():
    spec = main.app.openapi()

    assert "/api/search" not in spec["paths"]
    assert "SearchPayload" not in spec["components"]["schemas"]
    tags = {tag for operations in spec["paths"].values() for op in operations.values()
            for tag in op.get("tags", [])}
    assert "Search" not in tags
    assert "post" in spec["paths"]["/api/semantic-search"]


def test_former_endpoint_returns_404():
    client = TestClient(main.app)

    for response in (
        client.post("/api/search", json={"query": "coat"}),
        client.get("/api/search"),
    ):
        assert response.status_code == 404
        assert response.json() == {"detail": "Not Found"}
        assert "deprecation" not in response.headers
        assert "link" not in response.headers


def test_semantic_search_still_routes_and_validates():
    # Routing-level check: the request reaches the successor's validation,
    # without needing MongoDB or the FAISS index.
    response = TestClient(main.app).post("/api/semantic-search", json={"query": ""})

    assert response.status_code == 422


def test_no_tracked_backend_python_file_references_the_retired_code():
    result = subprocess.run(
        ["git", "grep", "-n", "-I", "-w", "-E", PATTERN, "--", ":(glob)backend/**/*.py"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    # git grep exits 1 when nothing matches.
    assert result.returncode in (0, 1), result.stderr
    hits = [
        line for line in result.stdout.splitlines()
        if line.split(":", 1)[0] != THIS_TEST
    ]
    assert hits == []

    # The bare legacy module name, not semantic_search.router.
    main_source = (BACKEND_DIR / "main.py").read_text(encoding="utf-8")
    assert not re.search(r"(?<![\w.])search\.router", main_source)
    assert re.search(r"(?<![\w.])semantic_search\.router", main_source)
