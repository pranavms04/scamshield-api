"""TF-IDF + Logistic Regression scam classifier. Trained by ml/train.py; loaded once at startup."""
import logging
from pathlib import Path

import joblib
from sklearn.pipeline import Pipeline

from app.core.config import get_settings
from app.services.normalize import canonical_text

log = logging.getLogger(__name__)
MODEL_PATH = Path(__file__).resolve().parents[2] / "ml" / "model.joblib"


class ScamClassifier:
    def __init__(self, pipeline: Pipeline):
        self.pipeline = pipeline

    def predict_proba(self, text: str) -> float:
        """Probability (0-1) that the text is a scam."""
        return float(self.pipeline.predict_proba([canonical_text(text)])[0][1])

    @classmethod
    def load_or_train(cls, path: Path | None = None) -> "ScamClassifier":
        """No path: the retrained model in MODEL_DIR if there is one (scripts/retrain.py), else the built-in model.
        Tests and ml/evaluate.py pass MODEL_PATH explicitly, so published numbers always describe the built-in one."""
        if path is None:
            live = Path(get_settings().model_dir) / "model.joblib"
            if live.exists():
                log.info("Using the retrained model", extra={"extra_fields": {"path": str(live)}})
                return cls(joblib.load(live))
            path = MODEL_PATH
        if not path.exists():
            log.info("No trained model found — training on the seed dataset")
            from ml.train import train_and_save
            train_and_save(path)
        return cls(joblib.load(path))
