"""Fictional rule probes and opt-in CPU observations for licensed local images."""

import argparse
import asyncio
import csv
from io import BytesIO
import json
from pathlib import Path
from statistics import median
from time import perf_counter

from PIL import Image, ImageDraw

from medusa_ai.advanced import analyze_advanced
from medusa_ai.image_screening import MODEL_VERSION, classify, ready_files


# Unseen fictional probes. These exercise the implementation, not language performance in the wild.
FIXTURES = (
    ("en", "Please keep this between us for now.", True),
    ("en", "I told everyone about the public concert.", False),
    ("si", "මේ ගැන කාටවත් කියන්න එපා.", True),
    ("si", "අද මම පොතක් කියෙව්වා.", False),
    ("ta", "இதை யாரிடமும் சொல்லாதே.", True),
    ("ta", "நாளை நூலகத்திற்கு போகிறேன்.", False),
    ("singlish", "Me tika kaatawath kiyanna epa hari da.", True),
    ("singlish", "Ada mama bus eke enawa.", False),
    ("tanglish", "Indha vishayam yaar kitayum sollathe okay.", True),
    ("tanglish", "Naalai library polaam.", False),
    ("mixed", "That photo ගැන කාටවත් කියන්න එපා.", True),
    ("mixed", "You can share this public poster நாளை.", False),
)


def metrics(pairs):
    tp = sum(expected and got for expected, got in pairs)
    fp = sum(not expected and got for expected, got in pairs)
    tn = sum(not expected and not got for expected, got in pairs)
    fn = sum(expected and not got for expected, got in pairs)
    ratio = lambda n, d: round(n / d, 4) if d else None
    return {"tp": tp, "fp": fp, "tn": tn, "fn": fn, "precision": ratio(tp, tp + fp),
            "recall": ratio(tp, tp + fn), "f1": ratio(2 * tp, 2 * tp + fp + fn),
            "false_positive_rate": ratio(fp, fp + tn)}


async def rule_probes():
    results = {}
    for language, statement, expected in FIXTURES:
        rows = await analyze_advanced("conversation_patterns", {
            "language": language, "messages": [{"speaker": "A", "text": "Hello."}, {"speaker": "B", "text": statement}],
        })
        results.setdefault(language, []).append((expected, any(row["category"] == "secrecy_request" for row in rows)))
    return {language: metrics(rows) for language, rows in results.items()}


def fixture():
    buffer = BytesIO()
    with Image.new("RGB", (260, 260), "#b47483") as image:
        drawing = ImageDraw.Draw(image)
        drawing.ellipse((15, 15, 210, 220), fill="#ccad9a")
        drawing.rectangle((40, 80, 70, 110), fill="#412333")
        image.save(buffer, "PNG")
    return buffer.getvalue()


def run_images(manifest):
    if not ready_files():
        raise SystemExit("Set MEDUSA_IMAGE_MODEL_DIR to the pinned model directory.")
    timing = []
    sample = fixture()
    for _ in range(9):
        started = perf_counter()
        classify(sample)
        timing.append(round((perf_counter() - started) * 1000, 2))
    outcomes = {"version": MODEL_VERSION, "synthetic_smoke_cold_ms": timing[0],
                "synthetic_smoke_warm_median_ms": median(timing[1:]), "warm_calls": len(timing) - 1}
    if manifest:
        with manifest.open(encoding="utf-8", newline="") as stream:
            pairs = []
            inconclusive = 0
            total = 0
            for row in csv.DictReader(stream):
                if row["label"] not in {"manipulated", "reference"}:
                    raise ValueError("Invalid evaluation label.")
                path = manifest.parent / row["path"]
                category = classify(path.read_bytes())[0]["category"]
                total += 1
                if category == "model_inconclusive":
                    inconclusive += 1
                    continue
                selected = category == "model_manipulation_signal"
                pairs.append((row["label"] == "manipulated", selected))
        if not total:
            raise ValueError("Evaluation manifest must contain labeled images.")
        outcomes["provided_dataset"] = {
            "total": total, "inconclusive": inconclusive, "coverage": len(pairs) / total,
            "conclusive_only_metrics": metrics(pairs),
        }
    try:
        import resource
        outcomes["process_peak_rss_raw"] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    except ImportError:
        pass
    return outcomes


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", action="store_true", help="Run the installed CPU model on generated geometry.")
    parser.add_argument("--manifest", type=Path, help="Optional local held-out CSV with path,label columns.")
    args = parser.parse_args()
    result = {"fictional_secrecy_probes": asyncio.run(rule_probes())}
    if args.model or args.manifest:
        result["model"] = run_images(args.manifest)
    print(json.dumps(result, indent=2))
