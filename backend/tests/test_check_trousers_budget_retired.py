"""WS-E3.17: scripts/check_trousers_budget.py is retired.

It printed BudgetService.search("trousers under $200"); the USD path and the
trousers path are both run by scripts/manual_multicurrency_budget.py.
Static checks only: no MongoDB, no network and no exchange-rate API.
"""

import subprocess
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
SCRIPTS_DIR = BACKEND_DIR / "scripts"

NAME = "check_trousers_budget"


def test_check_trousers_budget_script_is_retired():
    assert not (SCRIPTS_DIR / f"{NAME}.py").exists()


def test_manual_multicurrency_budget_script_still_exists():
    assert (SCRIPTS_DIR / "manual_multicurrency_budget.py").exists()


def test_no_tracked_file_references_the_retired_script():
    # Full literal name: it does not match the retained check_trousers script.
    result = subprocess.run(
        ["git", "grep", "-n", "-I", "-F", NAME, "--", "."],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    # git grep exits 1 when nothing matches.
    assert result.returncode in (0, 1), result.stderr
    allowed = {"backend/tests/test_check_trousers_budget_retired.py"}  # this test
    hits = [
        line for line in result.stdout.splitlines()
        if line.split(":", 1)[0] not in allowed
    ]
    assert hits == []
