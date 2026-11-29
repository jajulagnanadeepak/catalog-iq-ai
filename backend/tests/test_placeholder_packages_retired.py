"""WS-E3.31: the placeholder packages backend/agents/ and backend/embeddings/ are retired.

Both were added in the initial commit (5da0e32) as an __init__.py holding only
a docstring about planned modules, never imported and never changed. The
functionality they described lives in ai/copilot.py, routes/stylist.py,
routes/visual_search.py, search.py and create_hm_embeddings.py. Static checks
only: no retired module is imported.
"""

import subprocess
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
THIS_TEST = "backend/tests/test_placeholder_packages_retired.py"

NAME = r"(agents|embeddings)"
END = r"([^[:alnum:]_]|$)"  # the name is not part of a longer identifier

# POSIX ERE for `git grep -E`, one alternative per kind of reference.
PATTERN = "|".join(
    [
        # from agents import x / from .agents import x / from ..embeddings.y import z
        rf"(^|[^[:alnum:]_])from[[:space:]]+\.*{NAME}{END}",
        # from . import agents / from .. import x, embeddings
        rf"(^|[^[:alnum:]_])from[[:space:]]+\.+[[:space:]]+import[[:space:]]+([^#]*[^[:alnum:]_.])?{NAME}{END}",
        # import agents / import embeddings.x as y / import os, agents
        rf"^[[:space:]]*import[[:space:]]+([^#]*[^[:alnum:]_.])?{NAME}{END}",
        # importlib.import_module("agents") / __import__('embeddings')
        rf"(import_module|__import__)\([[:space:]]*[\"']\.*{NAME}([\"'.]|$)",
        # backend/agents, backend.embeddings, backend\agents
        rf"backend[./\\]{NAME}{END}",
        # directory paths: agents/ (README tree), path / "agents", os.path.join(..., "embeddings")
        rf"(^|[^[:alnum:]_.-]){NAME}/",
        rf"/[[:space:]]*[\"']{NAME}[\"'/]",
        rf"join\([^)]*[\"']{NAME}[\"']",
    ]
)

# Tracked backend Python files and the backend README. The historical review
# documents (CATALOGIQ_*.md), AGENTS.md and .agents/ are out of scope.
PATHSPECS = [":(glob)backend/**/*.py", "backend/README.md"]

SHOULD_MATCH = [
    "import agents",
    "import embeddings",
    "import agents.copilot as copilot",
    "import os, embeddings",
    "from agents import CopilotAgent",
    "from embeddings import vector_store",
    "from .agents import CopilotAgent",
    "from ..agents import CopilotAgent",
    "from .embeddings.text import encode",
    "from ..embeddings import vector_store",
    "from . import agents",
    "from .. import utils, embeddings",
    'importlib.import_module("agents")',
    "importlib.import_module('embeddings')",
    'importlib.import_module("agents.copilot")',
    '__import__("embeddings")',
    "see backend/agents/__init__.py",
    "backend.embeddings",
    "├── agents/                   # tree entry",
    "└── embeddings/               # tree entry",
    'path = BACKEND_DIR / "agents"',
    'os.path.join(BASE_DIR, "embeddings")',
]

SHOULD_NOT_MATCH = [
    "python create_hm_embeddings.py",
    "import create_hm_embeddings",
    'print("Generating embeddings...")',
    "embeddings = model.encode(texts)",
    "# Normalize embeddings so dot product gives cosine similarity.",
    "No embeddings or distances are used, so the check",
    "See AGENTS.md and .agents/skills/frontend-design/SKILL.md",
    "from agents_extra import helper",
    "import embeddings_util",
    "from catalog.embeddings_store import x",
    'record = {"embeddings": vector}',
    "import numpy as np  # embeddings",
    "Phase 3 will replace keyword scoring with vector embeddings.",
]


def _git_grep(paths, cwd, no_index=False):
    options = ["--no-index"] if no_index else []
    result = subprocess.run(
        ["git", "grep", *options, "-n", "-I", "-E", PATTERN, "--", *paths],
        cwd=cwd,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    # git grep exits 1 when nothing matches.
    assert result.returncode in (0, 1), result.stderr
    return result.stdout.splitlines()


def test_placeholder_packages_are_absent():
    assert not (BACKEND_DIR / "agents").exists()
    assert not (BACKEND_DIR / "embeddings").exists()


def test_pattern_matches_references_and_ignores_unrelated_text(tmp_path):
    # Same engine as the repository search: git grep -E, outside any repository.
    (tmp_path / "match.txt").write_text("\n".join(SHOULD_MATCH) + "\n", encoding="utf-8")
    (tmp_path / "nomatch.txt").write_text("\n".join(SHOULD_NOT_MATCH) + "\n", encoding="utf-8")

    matched = _git_grep(["match.txt"], tmp_path, no_index=True)
    matched_lines = {int(line.split(":", 2)[1]) for line in matched}
    missed = [text for i, text in enumerate(SHOULD_MATCH, 1) if i not in matched_lines]
    assert missed == []

    false_hits = _git_grep(["nomatch.txt"], tmp_path, no_index=True)
    assert false_hits == []


def test_no_tracked_backend_file_references_the_retired_packages():
    hits = [
        line for line in _git_grep(PATHSPECS, REPO_ROOT)
        if line.split(":", 1)[0] != THIS_TEST
    ]
    assert hits == []
