"""Phase 10.7: rule version 2.0 on quoted, indirect and code-switched messages (new fictional examples)."""

import importlib.util
import json
from pathlib import Path

import pytest

from medusa_ai.rules import RULE_VERSION
from medusa_ai.text import Excerpt, minimize
from medusa_ai.workflow import analyze

EVALUATION = Path(__file__).resolve().parents[2] / "ai-engine" / "evaluation"


def load_evaluator():
    spec = importlib.util.spec_from_file_location("medusa_evaluate", EVALUATION / "evaluate.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.asyncio
@pytest.mark.parametrize(("message", "language", "labels"), [
    # Direct, indirect and conditional threats.
    ("Better watch your back after school.", "en", {"threats"}),
    ("If you go to the police, I will break your arm.", "en", {"threats", "coercion"}),
    ("Unless you pay me, your videos go to your parents.", "en", {"blackmail", "coercion"}),
    # A threat someone received and forwards is evidence, so it stays flagged.
    ("He sent me this: 'I will kill you tonight.'", "en", {"threats"}),
    # Fiction, negation, idioms and delivery contexts are not threats.
    ("In the teledrama the villain says 'I will kill you' to the hero.", "en", set()),
    ("I'll never hurt you, promise.", "en", set()),
    ("I'll hit you up later about the notes.", "en", set()),
    ("Courier: I know where you live, parcel today.", "en", set()),
    ("හෙට උඹට ගහන්නම්.", "si", {"threats"}),
    ("නාට්‍යයේ 'උඹට ගහන්නම්' කියන දෙබස තියෙනවා.", "si", set()),
    ("නාට්‍යයේ චරිතය කෑගහනවා.", "si", set()),
    ("நாளை உன்னைக் குத்துவேன்.", "ta", {"threats"}),
    ("நான் உன்னைக் குத்த மாட்டேன்.", "ta", set()),
    ("salli dunne nathnam oyage video eka public karanawa.", "singlish", {"blackmail", "coercion"}),
    ("panam tharala na un video ah leak pannuven.", "tanglish", {"blackmail", "coercion"}),
    ("Tomorrow after class உன்னை அடிப்பேன், okay?", "mixed", {"threats"}),
    ("Movie scene: 'oyata gahannam' kiyala hero kiyanawa.", "mixed", set()),
])
async def test_rule_behaviour_on_new_examples(message, language, labels):
    result = await analyze(Excerpt(approved_excerpt=message, input_language=language))
    assert result["rule_version"] == RULE_VERSION == "harassment-rules-2.0"
    assert set(result["observed_indicators"]) == labels
    for finding in result["findings"]:
        assert minimize(message)[finding["start"]:finding["end"]] == finding["quote"]


@pytest.mark.asyncio
async def test_development_set_meets_the_targets():
    report = await load_evaluator().evaluate(EVALUATION / "fictional-harassment-dev-v2.json")
    assert report["items"] == 96
    assert all(row["met"] for row in report["targets"].values())
    assert report["messages"]["all"]["benign_flagged"] == 0


def test_frozen_sets_are_balanced_and_refuse_edits(tmp_path):
    evaluator = load_evaluator()
    frozen = EVALUATION / "fictional-harassment-heldout-v2.json"
    assert evaluator.verify_frozen(frozen)
    items = json.loads(frozen.read_text(encoding="utf-8"))["items"]
    assert len(items) >= 120
    for language in ("en", "si", "ta", "singlish", "tanglish", "mixed"):
        group = [item for item in items if item["language"] == language]
        assert len(group) == 24 and sum(bool(item["labels"]) for item in group) == 12
    # No message appears in both the development set and the frozen set.
    development = json.loads((EVALUATION / "fictional-harassment-dev-v2.json").read_text(encoding="utf-8"))["items"]
    assert not {item["text"] for item in items} & {item["text"] for item in development}

    copy = tmp_path / frozen.name
    copy.write_bytes(frozen.read_bytes().replace(b'"labels": []', b'"labels": ["threats"]', 1))
    (tmp_path / frozen.with_suffix(".sha256").name).write_bytes(frozen.with_suffix(".sha256").read_bytes())
    with pytest.raises(SystemExit):
        evaluator.verify_frozen(copy)
