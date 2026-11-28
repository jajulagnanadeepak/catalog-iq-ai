"""WS-E3.20: the duplicate repository-root routes/seasonal.py is retired.

It was a diverged, never-registered copy of backend/routes/seasonal.py, which
serves GET /api/seasonal. Static text checks only: the app is not imported or
started, and nothing connects to MongoDB.
"""

import re
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent


def test_root_routes_seasonal_and_directory_are_absent():
    assert not (REPO_ROOT / "routes" / "seasonal.py").exists()
    assert not (REPO_ROOT / "routes").exists()


def test_backend_seasonal_route_still_exists():
    assert (BACKEND_DIR / "routes" / "seasonal.py").is_file()


def test_main_still_registers_the_backend_seasonal_router():
    main = (BACKEND_DIR / "main.py").read_text(encoding="utf-8")
    # from routes import (..., seasonal, ...)
    assert re.search(r"from routes import \([^)]*\bseasonal\b[^)]*\)", main)
    assert "include_router(seasonal.router" in main
