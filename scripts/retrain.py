"""Teach the checker from real scam messages your moderators confirmed, without ever making it worse.

  python -m scripts.retrain                          # built-in examples + confirmed reports
  python -m scripts.retrain --extra-csv more.csv     # also a labelled dataset you are allowed to use (text,label)
  python -m scripts.retrain --dry-run                # only show what would happen

How it stays safe:
  1. Training data = the built-in examples + the message text of every CONFIRMED report (pending or rejected
     reports are never used, so a fake report can't teach it anything) + optional extra CSVs.
  2. Messages that are near-copies of the held-out test set are dropped, so the test stays honest.
  3. The new model is scored on the held-out test set. It's saved ONLY if it catches at least as many scams as the
     model in use, adds no more than one false alarm, never marks more than one normal message "Scam alert",
     and still separates scam from safe well (AUC >= 0.88). Otherwise nothing changes.
  4. It's saved to MODEL_DIR (ml/live by default, a volume in production) with its own accuracy report, so the
     /accuracy page shows the numbers of the model actually in use. Restart the app to load it.
"""
import argparse
import asyncio
import hashlib
import json
import sys
from difflib import SequenceMatcher
from pathlib import Path

import joblib
import pandas as pd
from sqlalchemy import select

import app.models  # noqa: F401
from app.core.config import get_settings
from app.db.session import SessionLocal, engine
from app.models import Report
from app.models.enums import ReportStatus
from app.services.classifier import ScamClassifier
from ml.evaluate import EVAL, TRAIN, evaluate, read
from ml.train import build_pipeline

GATE_AUC = 0.88


async def confirmed_report_messages() -> list[str]:
    async with SessionLocal() as db:
        rows = (await db.execute(select(Report.message_text).where(
            Report.status == ReportStatus.verified, Report.message_text.is_not(None)))).scalars().all()
    await engine.dispose()
    return [t.strip() for t in rows if t and len(t.strip()) >= 15]


def drop_test_lookalikes(texts: list[str], threshold: float = 0.8) -> tuple[list[str], int]:
    tests = [r["text"].lower() for r in read(EVAL)]
    kept = [t for t in texts if all(SequenceMatcher(None, t.lower(), e).ratio() < threshold for e in tests)]
    return kept, len(texts) - len(kept)


def passes_gate(new: dict, current: dict) -> list[str]:
    problems = []
    if new["scams_caught"]["hits"] < current["scams_caught"]["hits"]:
        problems.append(f"catches fewer scams ({new['scams_caught']['hits']} vs {current['scams_caught']['hits']})")
    if new["false_alarms"]["hits"] > current["false_alarms"]["hits"] + 1:
        problems.append(f"more false alarms ({new['false_alarms']['hits']} vs {current['false_alarms']['hits']})")
    if new["wrongly_red"]["hits"] > 1:
        problems.append(f"{new['wrongly_red']['hits']} normal messages marked Scam alert")
    if new["ranking_auc"]["combined"] < GATE_AUC:
        problems.append(f"separates scam from safe too poorly (AUC {new['ranking_auc']['combined']})")
    if new["leakage"]:
        problems.append("training data contains near-copies of test messages")
    return problems


async def run(a) -> int:
    seed = pd.read_csv(TRAIN)
    reports = await confirmed_report_messages()
    extra = pd.concat([pd.read_csv(p)[["text", "label"]] for p in a.extra_csv], ignore_index=True) if a.extra_csv else \
        pd.DataFrame(columns=["text", "label"])
    report_texts, dropped_r = drop_test_lookalikes(reports)
    extra_texts, dropped_e = drop_test_lookalikes(extra["text"].astype(str).tolist())
    extra = extra[extra["text"].astype(str).isin(set(extra_texts))]
    data = pd.concat([seed, pd.DataFrame({"text": report_texts, "label": 1}), extra], ignore_index=True)
    data = data.drop_duplicates(subset="text").reset_index(drop=True)
    data["label"] = data["label"].astype(int)
    print(f"Training data: {len(seed)} built-in + {len(report_texts)} confirmed reports + {len(extra)} extra "
          f"= {len(data)} messages ({dropped_r + dropped_e} dropped as near-copies of test messages)")
    if not report_texts and extra.empty:
        print("Nothing new to learn from yet: confirm some reports that include the message text.")
        return 0

    pipe = build_pipeline().fit(data["text"], data["label"])
    new = evaluate(ScamClassifier(pipe))
    current = evaluate(ScamClassifier.load_or_train())  # the model the app uses right now
    for label, r in (("current", current), ("new", new)):
        print(f"  {label:7} caught {r['scams_caught']['hits']}/{r['scams_caught']['n']}, false alarms "
              f"{r['false_alarms']['hits']}/{r['false_alarms']['n']}, wrongly red {r['wrongly_red']['hits']}, "
              f"AUC {r['ranking_auc']['combined']}")
    if problems := passes_gate(new, current):
        print("NOT saved: the new model would be worse:\n  - " + "\n  - ".join(problems))
        return 2
    if a.dry_run:
        print("Passed the quality gate (dry run: not saved)")
        return 0

    out = Path(get_settings().model_dir)
    out.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipe, out / "model.joblib")
    new["training_messages"] = len(data)
    new["learned_from_reports"] = len(report_texts)
    new["training_data_sha256"] = hashlib.sha256("\n".join(sorted(data["text"])).encode()).hexdigest()[:12]
    (out / "eval_report.json").write_text(json.dumps(new, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Saved to {out}/. Restart the app to start using it.")
    return 0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--extra-csv", type=Path, action="append", default=[], help="labelled CSV with text,label (1 = scam)")
    ap.add_argument("--dry-run", action="store_true")
    sys.exit(asyncio.run(run(ap.parse_args())))


if __name__ == "__main__":
    main()
