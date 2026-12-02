"""Public accuracy numbers, so people can decide how much to trust a result.

Two sources, kept separate on purpose:
  * test     - measured on a held-out set of messages the model never trained on (ml/evaluate.py)
  * live     - what real users answered to "Was this result helpful?" under their results
"""
import json
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import get_db
from app.models import Feedback
from app.models.enums import FeedbackCategory
from ml.evaluate import REPORT

router = APIRouter(prefix="/v1/model", tags=["model"])

LIVE_MIN_ANSWERS = 20  # below this, a percentage would mislead more than inform
PUBLIC_KEYS = ("test_set", "training_messages", "learned_from_reports", "scams_caught", "scam_alert_on_scams",
               "false_alarms", "wrongly_red", "by_difficulty", "scams_caught_by_type", "ranking_auc", "limits")


@lru_cache(maxsize=1)
def _test_results() -> dict | None:
    # A retrained model (scripts/retrain.py) writes its own report; show the numbers for the model actually in use
    live = Path(get_settings().model_dir) / "eval_report.json"
    path = live if live.exists() else REPORT
    if not path.exists():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    return {k: data[k] for k in PUBLIC_KEYS if k in data}


@router.get("/accuracy")
async def accuracy(db: AsyncSession = Depends(get_db)):
    """How often the checker is right: held-out test results plus live user answers."""
    total, helpful = (await db.execute(
        select(func.count(Feedback.id), func.sum(cast(Feedback.helpful, Integer)))
        .where(Feedback.category == FeedbackCategory.result, Feedback.helpful.is_not(None))
    )).one()
    total, helpful = int(total or 0), int(helpful or 0)
    return {
        "test": _test_results(),
        "live": {
            "answers": total,
            "helpful_pct": round(100 * helpful / total, 1) if total >= LIVE_MIN_ANSWERS else None,
            "min_answers": LIVE_MIN_ANSWERS,
        },
    }
