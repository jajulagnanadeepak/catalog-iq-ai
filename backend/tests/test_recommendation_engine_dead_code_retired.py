"""WS-E3.32: dead code in ai/recommendation_engine.py is retired.

The module used to define RecommendationEngine twice (Python kept only the
second), import `random` without using it, and carry an unused get_reason()
method. Static checks only: the module is parsed, not imported or run.
"""

import ast
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "ai" / "recommendation_engine.py"


def _tree():
    return ast.parse(MODULE.read_text(encoding="utf-8"))


def _engine_classes(tree):
    return [
        node for node in tree.body
        if isinstance(node, ast.ClassDef) and node.name == "RecommendationEngine"
    ]


def test_recommendation_engine_is_defined_exactly_once():
    assert len(_engine_classes(_tree())) == 1


def test_random_is_not_imported():
    for node in ast.walk(_tree()):
        if isinstance(node, ast.Import):
            assert "random" not in {alias.name.split(".")[0] for alias in node.names}
        elif isinstance(node, ast.ImportFrom):
            assert (node.module or "").split(".")[0] != "random"


def test_get_reason_is_not_defined():
    names = {
        node.name
        for node in ast.walk(_tree())
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
    }
    assert "get_reason" not in names


def test_surviving_engine_keeps_recommend():
    (engine,) = _engine_classes(_tree())
    methods = {
        node.name: node
        for node in engine.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
    }
    assert isinstance(methods.get("recommend"), ast.AsyncFunctionDef)
