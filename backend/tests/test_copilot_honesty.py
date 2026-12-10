"""Copilot answers honestly: no products for small talk or out-of-catalogue
requests, weak matches are labelled, and the budget path survives unrated
products (regression for the HTTP 500 found on 2026-12-10)."""

import asyncio

import pytest

import ai.copilot as copilot_module
from ai.copilot import ShoppingCopilot
from services.relevance import is_small_talk, is_weak


class FakeReranker:
    def __init__(self, scores):
        self.scores = scores

    def rerank(self, query, results, limit, max_category_ratio, session_intent):
        return [{"name": f"item {i}", "score": s} for i, s in enumerate(self.scores)][:limit]


@pytest.fixture
def copilot(monkeypatch):
    calls = []

    async def fake_search(message, top_k):
        calls.append(message)
        return [{"id": "x"}]

    monkeypatch.setattr(copilot_module, "semantic_search", fake_search)
    return ShoppingCopilot(), calls


def run(c, message, monkeypatch, scores=(0.8, 0.7)):
    import routes.semantic_search as ss
    monkeypatch.setattr(ss, "active_reranker", lambda: FakeReranker(list(scores)))
    return asyncio.run(c.chat(message))


@pytest.mark.parametrize("message", ["hi", "Hello!", "thanks", "how are you", "what is the weather", "!!!"])
def test_small_talk_returns_guidance_without_products(copilot, monkeypatch, message):
    c, calls = copilot
    result = run(c, message, monkeypatch)
    assert result["recommendations"] == []
    assert "shopping assistant" in result["response"]
    assert calls == []  # no retrieval at all


def test_product_requests_are_not_small_talk():
    for text in ["hi, I need a winter coat", "party outfit", "help me find shoes"]:
        assert not is_small_talk(text)


def test_out_of_catalogue_request_returns_no_products(copilot, monkeypatch):
    c, calls = copilot
    result = run(c, "laptop charger", monkeypatch)
    assert result["recommendations"] == [] and result["out_of_catalog"] is True
    assert calls == []


def test_weak_matches_are_flagged_not_hidden(copilot, monkeypatch):
    c, _ = copilot
    result = run(c, "something nice", monkeypatch, scores=(0.22, 0.2))
    assert len(result["recommendations"]) == 2
    assert result["low_confidence"] is True
    assert "couldn't find a strong match" in result["response"]


def test_strong_matches_are_reported_normally(copilot, monkeypatch):
    c, _ = copilot
    result = run(c, "black leather bag", monkeypatch, scores=(0.89, 0.88))
    assert result["low_confidence"] is False
    assert result["response"].startswith("I found 2 products")


def test_is_weak_handles_missing_scores():
    assert is_weak([]) is False
    assert is_weak([{"name": "no score"}]) is False
