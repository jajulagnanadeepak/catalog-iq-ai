"""WS-E3.30: the unused ProductQuery, SearchMatch and ProductInDB schemas are retired.

All three were added in the initial commit (5da0e32) and never imported,
instantiated or exposed in the OpenAPI schema. GET /api/products declares its
query parameters inline, /api/search builds its `matches` entries as plain
dicts, and routes use Product or raw MongoDB documents. The frontend
`ProductQuery` is a separate TypeScript interface and is not affected.
"""

import subprocess
from pathlib import Path

import models.product as product_models
import models.schemas as schema_models

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
THIS_TEST = "backend/tests/test_unused_schemas_retired.py"

RETIRED = {
    schema_models: ("ProductQuery", "SearchMatch"),
    product_models: ("ProductInDB",),
}

# Whole-word match only, so names such as extract_product_query do not match.
PATTERN = r"ProductQuery|SearchMatch|ProductInDB"


def test_retired_schemas_are_not_defined():
    for module, names in RETIRED.items():
        for name in names:
            assert not hasattr(module, name), f"{module.__name__}.{name} still exists"


def test_no_tracked_backend_python_file_references_the_retired_schemas():
    # Limited to tracked backend Python files: the historical review documents
    # (CATALOGIQ_*.md) and the frontend TypeScript ProductQuery are out of scope.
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


def test_live_schemas_are_preserved():
    for name in (
        "SignupRequest",
        "LoginRequest",
        "TokenResponse",
        "TokenData",
        "UserProfile",
        "UpdateProfileRequest",
        "SearchPayload",
        "IntentPayload",
        "IntentEntity",
        "IntentResult",
        "IntentEventPayload",
    ):
        assert hasattr(schema_models, name), name
    assert hasattr(product_models, "Product")
