"""WS-E3.28: direct tests for the consolidated stylist colour helpers.

routes/stylist.py now holds one copy of the "avoid bright" phrases and the
bright colour set, used by score_product and matches_color_preferences.
Pure in-memory checks: importing the route module does not connect anywhere.
"""

import pytest

from routes import stylist
from routes.stylist import StylistPayload

# The four phrases in the source; the module constant must not drift from them.
PHRASES = ("avoid bright", "no bright", "neutral colours", "neutral colors")


def test_phrase_list_matches_source():
    assert stylist.AVOID_BRIGHT_PHRASES == PHRASES


@pytest.mark.parametrize(
    ("colors", "expected"),
    [
        ([" RED "], True),        # whitespace and case are normalised
        (["red"], True),
        (["Red"], True),
        (["  Hot Pink "], True),  # multi-word colour
        (["Navy", "White"], False),
    ],
)
def test_bright_colour_matching_is_normalised(colors, expected):
    assert stylist.has_bright_color({"colors": colors}) is expected


@pytest.mark.parametrize("phrase", PHRASES)
def test_each_phrase_triggers_avoid_bright(phrase):
    payload = StylistPayload(notes=f"Please {phrase.upper()} today")
    red_top = {"colors": [" RED "]}

    assert stylist.wants_no_bright_colors(payload) is True
    assert stylist.matches_color_preferences(red_top, payload) is False
    assert stylist.matches_color_preferences({"colors": ["Navy"]}, payload) is True


@pytest.mark.parametrize("notes", ["bright", "I like bright colours"])
def test_bright_alone_does_not_trigger(notes):
    payload = StylistPayload(notes=notes)

    assert stylist.wants_no_bright_colors(payload) is False
    assert stylist.matches_color_preferences({"colors": ["Red"]}, payload) is True
