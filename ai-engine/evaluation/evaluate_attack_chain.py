"""Report pair-level results on the fictional attack-chain regression fixture."""

import asyncio
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

from medusa_ai.attack_chain import Incident, Snapshot, attack_chain, pair_key

START = datetime(2026, 1, 1, tzinfo=timezone.utc)


async def main():
    dataset = json.loads(Path(__file__).with_name("fictional-relationships-v1.json").read_text(encoding="utf-8"))
    tp = fp = fn = 0
    errors = []
    for case in dataset["cases"]:
        snapshot = Snapshot(case["id"], "fictional-owner", tuple(
            Incident(row["id"], case["id"], "fictional-owner", row["kind"],
                     START + timedelta(days=row["day"]), row["channel"],
                     {tag: f"{row['id']}-{tag}" for tag in row.get("tags", [])}, tuple(row.get("evidence", [])))
            for row in case["incidents"]
        ))

        async def load():
            return snapshot

        result = await attack_chain(load, owner=snapshot.owner, case_id=snapshot.case_id)
        actual = {pair_key(edge["source_incident_id"], edge["target_incident_id"]) for edge in result["relationships"]}
        expected = {pair_key(*pair) for pair in case["expected"]}
        tp += len(actual & expected)
        fp += len(actual - expected)
        fn += len(expected - actual)
        if actual != expected:
            errors.append({"case": case["id"], "extra": sorted(actual - expected), "missed": sorted(expected - actual)})
    print(json.dumps({
        "dataset": dataset["version"], "cases": len(dataset["cases"]), "tp": tp, "fp": fp, "fn": fn,
        "precision": round(tp / (tp + fp), 3) if tp + fp else 0,
        "recall": round(tp / (tp + fn), 3) if tp + fn else 0,
        "f1": round(2 * tp / (2 * tp + fp + fn), 3) if tp + fp + fn else 0,
        "errors": errors,
    }, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
