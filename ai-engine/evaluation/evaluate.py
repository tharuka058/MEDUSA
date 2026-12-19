"""Evaluate the deterministic rules on a versioned fictional dataset.

A dataset with a sibling ``.sha256`` file is frozen: the evaluator refuses to run if the file was edited.
Use ``--summary`` on held-out data so per-message errors are not seen while rules are still being changed.
"""

import argparse
import asyncio
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import sys

from medusa_ai.text import Excerpt
from medusa_ai.workflow import analyze

DATA = Path(__file__).with_name("fictional-harassment-v1.json")
TARGETS = {"precision": 0.85, "recall": 0.80}


def measures(tp, fp, fn):
    precision = tp / (tp + fp) if tp + fp else 0
    recall = tp / (tp + fn) if tp + fn else 0
    return {
        "tp": tp, "fp": fp, "fn": fn,
        "precision": round(precision, 3), "recall": round(recall, 3),
        "f1": round(2 * precision * recall / (precision + recall), 3) if precision + recall else 0,
    }


def verify_frozen(path: Path):
    sidecar = path.with_suffix(".sha256")
    if not sidecar.exists():
        return None
    expected = sidecar.read_text(encoding="utf-8").split()[0]
    actual = sha256(path.read_bytes()).hexdigest()
    if actual != expected:
        sys.exit(f"{path.name} changed after it was frozen (expected {expected}, found {actual}).")
    return actual


async def evaluate(path: Path, summary: bool = False) -> dict:
    frozen = verify_frozen(path)
    data = json.loads(path.read_text(encoding="utf-8"))
    labels = defaultdict(lambda: [0, 0, 0])        # micro-averaged label counts
    binary = defaultdict(lambda: [0, 0, 0])        # message level: any harmful label or none
    messages = defaultdict(lambda: [0, 0, 0, 0])
    errors = []
    version = None
    for item in data["items"]:
        result = await analyze(Excerpt(approved_excerpt=item["text"], input_language=item["language"]))
        version = result["rule_version"]
        predicted, expected = set(result["observed_indicators"]), set(item["labels"])
        counts = [len(predicted & expected), len(predicted - expected), len(expected - predicted)]
        flagged, harmful = bool(predicted), bool(expected)
        message = [int(flagged and harmful), int(flagged and not harmful), int(harmful and not flagged)]
        for group in (item["language"], "all"):
            for index, count in enumerate(counts):
                labels[group][index] += count
            for index, count in enumerate(message):
                binary[group][index] += count
            summary_row = messages[group]
            summary_row[0] += 1
            summary_row[1] += predicted == expected
            summary_row[2] += not expected
            summary_row[3] += not expected and flagged
        if counts[1] or counts[2]:
            errors.append({"id": item["id"], "language": item["language"],
                           "false_positive": sorted(predicted - expected), "false_negative": sorted(expected - predicted)})
    overall = measures(*labels["all"])
    report = {
        "dataset": data["version"], "sha256": frozen, "items": len(data["items"]), "system": version,
        "label_metrics": {name: measures(*counts) for name, counts in labels.items()},
        "message_metrics": {name: measures(*counts) for name, counts in binary.items()},
        "messages": {
            name: {"messages": total, "exact_matches": exact, "benign": benign, "benign_flagged": flagged,
                   "benign_false_positive_rate": round(flagged / benign, 3) if benign else None}
            for name, (total, exact, benign, flagged) in messages.items()
        },
        "targets": {name: {"target": target, "label_level": overall[name], "met": overall[name] >= target}
                    for name, target in TARGETS.items()},
    }
    if summary:
        report["errors_hidden"] = len(errors)
    else:
        report["errors"] = errors
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATA)
    parser.add_argument("--summary", action="store_true", help="omit per-message errors (use on held-out data)")
    arguments = parser.parse_args()
    print(json.dumps(asyncio.run(evaluate(arguments.dataset, arguments.summary)), indent=2, ensure_ascii=False))
