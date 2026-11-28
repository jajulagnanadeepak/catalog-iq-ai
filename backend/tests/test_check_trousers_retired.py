"""WS-E3.18: scripts/check_trousers.py is retired.

It printed ProductService.list_products(max_price=200, sort="price-asc"), the
same call GET /api/products?maxPrice=200&sort=price-asc makes. Static checks
only: no MongoDB, no network; importing ProductService does not connect.
"""

import inspect
import subprocess
from pathlib import Path

from services.product_service import ProductService

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent

NAME = "check_trousers"


def test_check_trousers_script_is_retired():
    assert not (BACKEND_DIR / "scripts" / f"{NAME}.py").exists()


def test_product_service_list_products_still_exists():
    assert inspect.iscoroutinefunction(ProductService.list_products)


def test_no_tracked_file_references_the_retired_script():
    # -w: whole word, so the longer name retired in WS-E3.17 does not match.
    result = subprocess.run(
        ["git", "grep", "-n", "-I", "-w", NAME, "--", "."],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    # git grep exits 1 when nothing matches.
    assert result.returncode in (0, 1), result.stderr
    allowed = {"backend/tests/test_check_trousers_retired.py"}  # this test
    hits = [
        line for line in result.stdout.splitlines()
        if line.split(":", 1)[0] not in allowed
    ]
    assert hits == []
