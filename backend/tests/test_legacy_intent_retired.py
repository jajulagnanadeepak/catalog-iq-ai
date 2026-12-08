"""WS-E3.36-S8: the legacy POST /api/intent classifier is retired.

The classify_intent route, services/intent_service.py and the IntentPayload,
IntentEntity and IntentResult schemas are removed. There is no compatible
successor. POST /api/intent/event is a separate, active endpoint on the same
router and must stay. The app is exercised without running its lifespan, so
nothing connects to MongoDB or loads the search index.
"""

import importlib.util
import subprocess
from pathlib import Path

from fastapi.testclient import TestClient

import main
import models.schemas as schema_models

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
THIS_TEST = "backend/tests/test_legacy_intent_retired.py"

RETIRED_SCHEMAS = ("IntentPayload", "IntentEntity", "IntentResult")

# Whole-word (git grep -w), backend Python files only, so session_intent_service
# and IntentEventPayload do not match.
PATTERN = r"IntentService|intent_service|IntentPayload|IntentEntity|IntentResult|classify_intent"


def route_methods():
    # FastAPI >= 0.16x nests included routers, so app.routes is no longer flat;
    # the OpenAPI schema is the public list of registered (path, method) pairs.
    return {
        (path, method.upper())
        for path, ops in main.app.openapi()["paths"].items()
        for method in ops
    }


def test_legacy_intent_returns_404():
    response = TestClient(main.app).post("/api/intent", json={"query": "warm coat"})

    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


def test_legacy_intent_is_not_registered():
    assert not any(path == "/api/intent" for path, _ in route_methods())


def test_legacy_intent_is_absent_from_openapi():
    spec = main.app.openapi()

    assert "/api/intent" not in spec["paths"]
    for name in RETIRED_SCHEMAS:
        assert name not in spec["components"]["schemas"]
    # The Intent tag stays: the active event route uses it.
    assert spec["paths"]["/api/intent/event"]["post"]["tags"] == ["Intent"]


def test_intent_service_module_is_gone():
    assert not (BACKEND_DIR / "services" / "intent_service.py").exists()
    assert importlib.util.find_spec("services.intent_service") is None


def test_retired_schemas_are_not_defined():
    for name in RETIRED_SCHEMAS:
        assert not hasattr(schema_models, name), name
    assert hasattr(schema_models, "IntentEventPayload")


def test_intent_event_route_remains_and_validates():
    assert ("/api/intent/event", "POST") in route_methods()

    response = TestClient(main.app).post("/api/intent/event", json={})

    assert response.status_code == 422


def test_intent_detector_and_semantic_search_remain():
    from ai.intent_detector import IntentDetector

    assert IntentDetector().detect_intent("warm coat under $300")["intent"] == "budget_search"
    assert ("/api/semantic-search", "POST") in route_methods()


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
