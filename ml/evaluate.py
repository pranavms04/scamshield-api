"""Measure how often the checker is right, on messages it has never seen.   Run:  python -m ml.evaluate

Scores every row of ml/data/eval_messages.csv with the SAME formula as the API (app.services.risk), then
reports the numbers users care about, with 95% confidence ranges (the set is small, so ranges matter):

  * scams caught       - scam messages marked "Be careful" or "Scam alert"   (missing a scam is the costly error)
  * false alarms       - safe messages marked "Be careful" or "Scam alert"   (too many and people stop trusting it)
  * wrongly red        - safe messages marked "Scam alert"                    (the worst false alarm)

Writes ml/eval_report.json, which the API serves at /v1/model/accuracy and CI checks in tests/test_model_quality.py.

Offline limits (stated in the report): no "similar confirmed scams" (needs the database) and no number/UPI/link
reputation. Both only ever RAISE the score, so for scams these numbers are a floor, not a ceiling.
"""
import csv
import hashlib
import json
import math
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path

from sklearn.metrics import roc_auc_score

from app.models.enums import Verdict
from app.services.classifier import MODEL_PATH, ScamClassifier
from app.services.risk import content_score, verdict_for
from app.services.rules import rule_flags

ROOT = Path(__file__).parent
EVAL = ROOT / "data" / "eval_messages.csv"
TRAIN = ROOT / "data" / "seed_messages.csv"
REPORT = ROOT / "eval_report.json"


def wilson(hits: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% confidence range for a proportion. Honest on small samples, unlike +-2 standard errors."""
    if n == 0:
        return 0.0, 0.0
    p = hits / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return round(max(0.0, centre - half), 3), round(min(1.0, centre + half), 3)


def rate(hits: int, n: int) -> dict:
    lo, hi = wilson(hits, n)
    return {"value": round(hits / n, 3) if n else None, "hits": hits, "n": n, "ci95": [lo, hi]}


def read(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def leakage(eval_rows: list[dict], train_rows: list[dict], threshold: float = 0.8) -> list[dict]:
    """Test messages that are (near-)copies of training messages would make the numbers look better than they are."""
    out = []
    for e in eval_rows:
        for t in train_rows:
            r = SequenceMatcher(None, e["text"].lower(), t["text"].lower()).ratio()
            if r >= threshold:
                out.append({"eval": e["text"], "train": t["text"], "similarity": round(r, 2)})
    return out


def evaluate(classifier: ScamClassifier | None = None, eval_path: Path = EVAL, train_path: Path = TRAIN) -> dict:
    classifier = classifier or ScamClassifier.load_or_train(MODEL_PATH)
    rows = read(eval_path)
    scored = []
    for r in rows:
        flags = rule_flags(r["text"])
        p = classifier.predict_proba(r["text"])
        score = round(content_score(p, flags, None), 3)
        scored.append({**r, "label": int(r["label"]), "classifier": round(p, 3), "flags": len(flags),
                       "score": score, "verdict": verdict_for(score).value})

    scams = [s for s in scored if s["label"] == 1]
    safe = [s for s in scored if s["label"] == 0]
    flagged = lambda s: s["verdict"] != Verdict.likely_safe.value  # noqa: E731
    red = lambda s: s["verdict"] == Verdict.high_risk.value  # noqa: E731

    by_difficulty = {}
    for d in ("normal", "hard"):
        sc = [s for s in scams if s["difficulty"] == d]
        sf = [s for s in safe if s["difficulty"] == d]
        by_difficulty[d] = {"scams_caught": rate(sum(map(flagged, sc)), len(sc)),
                            "false_alarms": rate(sum(map(flagged, sf)), len(sf))}

    by_type = defaultdict(list)
    for s in scams:
        by_type[s["scam_type"]].append(s)

    y = [s["label"] for s in scored]
    report = {
        # The model is rebuilt from this file when model.joblib is missing (as in CI and Docker), so the training
        # data's fingerprint identifies the model these numbers belong to (line endings ignored: git may convert them).
        "training_data_sha256": hashlib.sha256(train_path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()[:12],
        "test_set": {"messages": len(scored), "scams": len(scams), "safe": len(safe),
                     "hard": sum(s["difficulty"] == "hard" for s in scored), "file": str(eval_path.relative_to(ROOT.parent))},
        "training_messages": len(read(train_path)),
        "scams_caught": rate(sum(map(flagged, scams)), len(scams)),
        "scam_alert_on_scams": rate(sum(map(red, scams)), len(scams)),
        "false_alarms": rate(sum(map(flagged, safe)), len(safe)),
        "wrongly_red": rate(sum(map(red, safe)), len(safe)),
        "by_difficulty": by_difficulty,
        "scams_caught_by_type": {t: rate(sum(map(flagged, v)), len(v)) for t, v in sorted(by_type.items())},
        # How well each part separates scam from safe on its own (1.0 = perfect, 0.5 = coin flip)
        "ranking_auc": {
            "combined": round(roc_auc_score(y, [s["score"] for s in scored]), 3),
            "classifier_only": round(roc_auc_score(y, [s["classifier"] for s in scored]), 3),
            "rules_only": round(roc_auc_score(y, [s["flags"] for s in scored]), 3),
        },
        "confusion": {
            f"{'scam' if lab else 'safe'}->{v.value}": sum(1 for s in scored if s["label"] == lab and s["verdict"] == v.value)
            for lab in (1, 0) for v in Verdict
        },
        "missed_scams": [{"text": s["text"], "score": s["score"]} for s in scams if not flagged(s)],
        "false_alarm_examples": [{"text": s["text"], "score": s["score"], "verdict": s["verdict"]} for s in safe if flagged(s)],
        "leakage": leakage(rows, read(train_path)),
        "limits": [
            "This test looks at the message text only. On the live site we also check reports about the numbers, UPI IDs "
            "and links in it, which can only add warnings, so real scams are caught at least this often.",
            "The test messages were written by our team to look like real ones. Real messages can be different, "
            "so treat these numbers as a guide, not a promise.",
        ],
    }
    return report


def pct(r: dict) -> str:
    lo, hi = r["ci95"]
    return f"{r['value'] * 100:5.1f}%  ({r['hits']}/{r['n']}, 95% range {lo * 100:.0f}-{hi * 100:.0f}%)"


def main() -> None:
    rep = evaluate()
    REPORT.write_text(json.dumps(rep, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    t = rep["test_set"]
    print(f"Test set: {t['messages']} unseen messages ({t['scams']} scam, {t['safe']} safe, {t['hard']} hard)"
          f" - model trained on {rep['training_messages']}")
    print(f"  Scams caught        {pct(rep['scams_caught'])}")
    print(f"  Scam alert (red)    {pct(rep['scam_alert_on_scams'])}")
    print(f"  False alarms        {pct(rep['false_alarms'])}")
    print(f"  Safe marked red     {pct(rep['wrongly_red'])}")
    for d, v in rep["by_difficulty"].items():
        print(f"  [{d:6}] caught {pct(v['scams_caught'])} | false alarms {pct(v['false_alarms'])}")
    print("  Ranking AUC:", rep["ranking_auc"])
    print("  By scam type:", {k: f"{v['hits']}/{v['n']}" for k, v in rep["scams_caught_by_type"].items()})
    if rep["missed_scams"]:
        print("\nMissed scams:")
        for m in rep["missed_scams"]:
            print(f"  {m['score']:.2f}  {m['text'][:110]}")
    if rep["false_alarm_examples"]:
        print("\nFalse alarms:")
        for m in rep["false_alarm_examples"]:
            print(f"  {m['score']:.2f} {m['verdict']:11} {m['text'][:100]}")
    if rep["leakage"]:
        print("\nWARNING: test messages too close to training messages:", rep["leakage"])
    print(f"\nwrote {REPORT}")


if __name__ == "__main__":
    main()
