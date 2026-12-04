"""Evaluate the deterministic baseline on the versioned fictional dataset."""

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


async def main():
    data = json.loads(DATA.read_text(encoding="utf-8"))
    grouped = defaultdict(lambda: [0, 0, 0])
    errors = []
    for item in data["items"]:
        result = await analyze(Excerpt(approved_excerpt=item["text"], input_language=item["language"]))
        predicted = set(result["observed_indicators"])
        expected = set(item["labels"])
        counts = [len(predicted & expected), len(predicted - expected), len(expected - predicted)]
        for group in (item["language"], "all"):
            for i, count in enumerate(counts):
                grouped[group][i] += count
        if counts[1] or counts[2]:
            errors.append({"id": item["id"], "language": item["language"],
                           "false_positive": sorted(predicted - expected), "false_negative": sorted(expected - predicted)})
    print(json.dumps({
        "dataset": data["version"], "items": len(data["items"]), "system": result["rule_version"],
        "micro_metrics": {name: measures(*counts) for name, counts in grouped.items()},
        "errors": errors,
    }, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
