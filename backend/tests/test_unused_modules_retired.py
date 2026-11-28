"""WS-E3.25: the unused utils/pagination.py and models/search.py are retired.

utils/pagination.py was last imported by services/product_service.py before
8962c27 (which switched to MongoDB skip/limit); models/search.py was never
imported. The live request model is the SearchRequest in
routes/semantic_search.py. Static checks only: nothing is imported or run.
"""

import re
import subprocess
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
THIS_TEST = "backend/tests/test_unused_modules_retired.py"

# Python module paths / dotted names only: frontend pagination.tsx and the
# TypeScript paginate/Paginated helpers do not match.
PATTERN = r"utils[./]pagination|pagination\.py|models[./]search"


def test_retired_modules_are_absent():
    assert not (BACKEND_DIR / "utils" / "pagination.py").exists()
    assert not (BACKEND_DIR / "models" / "search.py").exists()


def test_no_tracked_file_references_the_retired_modules():
    result = subprocess.run(
        ["git", "grep", "-n", "-I", "-E", PATTERN, "--", "."],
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


def test_live_semantic_search_request_contract_is_preserved():
    source = (BACKEND_DIR / "routes" / "semantic_search.py").read_text(encoding="utf-8")
    match = re.search(
        r"^class SearchRequest\(BaseModel\):\n((?:[ \t]+.*\n?)+)", source, re.MULTILINE
    )
    assert match, "SearchRequest not defined in routes/semantic_search.py"
    body = match.group(1)
    for field in ("query", "top_k", "session_id"):
        assert re.search(rf"^\s+{field}\s*:", body, re.MULTILINE), field
