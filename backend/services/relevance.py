"""Honest relevance signals shared by search and the copilot.

Measured on the live index (2026-12-10): real product queries score 0.6–0.9
at rank 1, while vague-but-valid ("party outfit" 0.31, "something nice for a
date" 0.22) and meaningless input ("asdf" 0.17, "hi" 0.31) overlap. A score
cut-off would therefore hide genuine results, so weak matches are *flagged*,
never dropped. Small talk is recognised by explicit phrases instead.
"""

from __future__ import annotations

import re

WEAK_MATCH_SCORE = 0.35

_SMALL_TALK = re.compile(
    r"^(hi|hii+|hello|hey|yo|hola|namaste|good (morning|afternoon|evening|night)|"
    r"thanks?( you)?|thank u|thx|ok(ay)?|cool|nice|bye|goodbye|see you|"
    r"how are you( doing)?|what'?s up|sup|who are you|what can you do|help|"
    r"tell me a joke|what is the weather|what'?s the weather( like)?)[\s!?.]*$",
    re.IGNORECASE,
)
_NO_WORDS = re.compile(r"^[\W\d_]+$")


def is_small_talk(message: str) -> bool:
    text = message.strip()
    return bool(_SMALL_TALK.match(text) or _NO_WORDS.match(text))


def top_score(products: list[dict]) -> float | None:
    scores = [p.get("score") for p in products if isinstance(p.get("score"), (int, float))]
    return max(scores) if scores else None


def is_weak(products: list[dict]) -> bool:
    best = top_score(products)
    return best is not None and best < WEAK_MATCH_SCORE


COPILOT_HELP = (
    "I'm a shopping assistant for this store, so I can only help with products. "
    "Try something like \"a warm winter coat\", \"office outfit under $200\" or "
    "\"summer dresses in red\"."
)
