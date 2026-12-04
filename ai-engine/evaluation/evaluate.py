"""Evaluate the deterministic baseline on the versioned fictional dataset."""

import argparse
import asyncio
from collections import defaultdict
import json
from pathlib import Path

from medusa_ai.text import Excerpt
from medusa_ai.workflow import analyze

DATA = Path(__file__).with_name("fictional-harassment-v1.json")


def measures(tp, fp, fn):
    precision = tp / (tp + fp) if tp + fp else 0
    recall = tp / (tp + fn) if tp + fn else 0
    return {
        "tp": tp, "fp": fp, "fn": fn,
        "precision": round(precision, 3), "recall": round(recall, 3),
        "f1": round(2 * precision * recall / (precision + recall), 3) if precision + recall else 0,
    }


async def main(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    grouped = defaultdict(lambda: [0, 0, 0])
    messages = defaultdict(lambda: [0, 0, 0, 0])
    errors = []
    for item in data["items"]:
        result = await analyze(Excerpt(approved_excerpt=item["text"], input_language=item["language"]))
        predicted = set(result["observed_indicators"])
        expected = set(item["labels"])
        counts = [len(predicted & expected), len(predicted - expected), len(expected - predicted)]
        for group in (item["language"], "all"):
            for i, count in enumerate(counts):
                grouped[group][i] += count
            summary = messages[group]
            summary[0] += 1
            summary[1] += predicted == expected
            summary[2] += not expected
            summary[3] += not expected and bool(predicted)
        if counts[1] or counts[2]:
            errors.append({"id": item["id"], "language": item["language"],
                           "false_positive": sorted(predicted - expected), "false_negative": sorted(expected - predicted)})
    print(json.dumps({
        "dataset": data["version"], "items": len(data["items"]), "system": result["rule_version"],
        "micro_metrics": {name: measures(*counts) for name, counts in grouped.items()},
        "message_metrics": {
            name: {"messages": total, "exact_matches": exact, "benign": benign, "benign_flagged": flagged,
                   "benign_false_positive_rate": round(flagged / benign, 3) if benign else None}
            for name, (total, exact, benign, flagged) in messages.items()
        },
        "errors": errors,
    }, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATA)
    asyncio.run(main(parser.parse_args().dataset))
