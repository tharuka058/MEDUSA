"""Phase 10.7: the rule engine stays fast on hostile input and never cites redacted or invented text."""

import time

import pytest

from medusa_ai.rules import classify
from medusa_ai.text import Excerpt, minimize, normalize
from medusa_ai.workflow import analyze

HOSTILE = [
    "if you " * 570,
    "'" * 3999,
    "I will " + "very " * 790 + "hurt you",
    "ඔයා " * 990,
    "உன் " * 1300,
    ("oya " + "nathnam " * 3) * 280,
    "“" + "a" * 3990 + "”",
]


@pytest.mark.parametrize("text", HOSTILE)
def test_classification_is_fast_on_hostile_input(text):
    normalized, _ = normalize(text[:4000])
    started = time.perf_counter()
    classify(normalized)
    assert time.perf_counter() - started < 1.5


@pytest.mark.asyncio
async def test_findings_quote_the_minimized_text_only():
    message = "If you report me I will leak your number +94 71 234 5678 and email fictional@example.org to everyone."
    result = await analyze(Excerpt(approved_excerpt=message, input_language="en"))
    assert set(result["observed_indicators"]) == {"threats", "coercion"}
    minimized = minimize(message)
    for finding in result["findings"]:
        assert finding["quote"] == minimized[finding["start"]:finding["end"]]
        assert "+94" not in finding["quote"] and "@example.org" not in finding["quote"]
