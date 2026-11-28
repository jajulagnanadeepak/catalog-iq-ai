"""WS-E3.19: the tracked service backup copies are retired.

semantic_reranker.py.before_relevance_fix was identical to semantic_reranker.py
at 87dbfdb, and recommendation_service.py.backup was an older draft of the
product-type filter that the current module supersedes; git history keeps both.
Static checks only: importing the services does not connect to MongoDB.
"""

import subprocess
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
SERVICES_DIR = BACKEND_DIR / "services"

RETIRED = (
    SERVICES_DIR / "recommendation_service.py.backup",
    SERVICES_DIR / "semantic_reranker.py.before_relevance_fix",
)


def test_service_backup_files_are_absent():
    for path in RETIRED:
        assert not path.exists(), path


def test_no_tracked_backup_copies():
    result = subprocess.run(
        ["git", "ls-files", "--", "*.backup", "*.before_*"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    # Ignore index entries already deleted in the working tree (pre-commit).
    tracked = [p for p in result.stdout.splitlines() if (REPO_ROOT / p).exists()]
    assert tracked == []


def test_real_service_modules_still_import():
    from services.recommendation_service import RecommendationService
    from services.semantic_reranker import SemanticReranker

    assert isinstance(RecommendationService, type)
    assert isinstance(SemanticReranker, type)
