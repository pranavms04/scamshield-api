"""Is the checker actually right? These tests fail the build if accuracy drops, if the numbers we show users
can't be reproduced, or if simple tricks change the verdict.

The accuracy floors sit a little BELOW today's numbers (see ml/eval_report.json). Raise them when the model
improves; never lower them to make a change pass without saying why in the commit."""
import csv
import json
import random
import re
from functools import cache
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.models.enums import Verdict
from app.services.classifier import MODEL_PATH, ScamClassifier
from app.services.risk import content_score, verdict_for
from app.services.rules import rule_flags
from ml.evaluate import EVAL, REPORT, evaluate

ROWS = list(csv.DictReader(EVAL.open(encoding="utf-8")))
SCAMS = [r["text"] for r in ROWS if r["label"] == "1"]
SAFE = [r["text"] for r in ROWS if r["label"] == "0"]


@cache
def classifier() -> ScamClassifier:
    return ScamClassifier.load_or_train(MODEL_PATH)  # the built-in model, never a locally retrained one


@cache
def report() -> dict:
    return evaluate(classifier())


def score(text: str) -> float:
    return content_score(classifier().predict_proba(text), rule_flags(text), None)


# --- Accuracy on the held-out test set ------------------------------------------------------
def test_catches_most_scams():
    assert report()["scams_caught"]["value"] >= 0.75, report()["missed_scams"]


def test_few_false_alarms():
    assert report()["false_alarms"]["value"] <= 0.20, report()["false_alarm_examples"]


def test_normal_messages_are_almost_never_marked_scam_alert():
    # A red "Scam alert" on a real bank message is the error that destroys trust fastest.
    assert report()["wrongly_red"]["hits"] <= 1, report()["false_alarm_examples"]


def test_separates_scam_from_safe():
    assert report()["ranking_auc"]["combined"] >= 0.88


def test_test_set_is_not_in_the_training_data():
    assert report()["leakage"] == [], "near-copies of test messages in training data make the numbers meaningless"


def test_published_numbers_are_reproducible():
    """The accuracy page shows ml/eval_report.json. If the model or data changed, re-run `python -m ml.evaluate`."""
    published = json.loads(Path(REPORT).read_text(encoding="utf-8"))
    fresh = report()
    assert published["training_data_sha256"] == fresh["training_data_sha256"], "training data changed: re-run ml.evaluate"
    for key in ("scams_caught", "false_alarms", "wrongly_red", "scam_alert_on_scams"):
        assert abs(published[key]["hits"] - fresh[key]["hits"]) <= 1, key  # ±1 for library-version float noise
        assert published[key]["n"] == fresh[key]["n"], key


# --- Cases that must never go wrong ---------------------------------------------------------
@pytest.mark.parametrize("text", [
    "Share the OTP you just received to stop your account being blocked",
    "Enter your UPI PIN to receive Rs 5,000 cashback",
    "This is CBI. You are under digital arrest for money laundering. Do not disconnect the call",
    "Your KYC has expired, account blocked today. Update at bit.ly/kyc-upd",
])
def test_obvious_scams_are_never_called_safe(text):
    assert verdict_for(score(text)) != Verdict.likely_safe


@pytest.mark.parametrize("text", [
    "Your OTP for login is 482913. Do not share it with anyone. -SBI",
    "Rs 450.00 debited from A/c XX1234 via UPI to Swiggy. Avl bal Rs 12,340",
    "Hi, are we still meeting for lunch tomorrow at 1?",
    "Your salary of Rs 42,000 has been credited to A/c XX5678",
])
def test_everyday_messages_are_never_scam_alert(text):
    assert verdict_for(score(text)) != Verdict.high_risk


# --- Behaviour: simple tricks must not change the answer ------------------------------------
ZERO_WIDTH = st.sampled_from(["​", "‌", "‍", "⁠", "﻿"])


@settings(max_examples=60, deadline=None)
@given(st.sampled_from(SCAMS + SAFE), st.sampled_from(["upper", "lower", "spaces", "newlines", "zero_width"]), ZERO_WIDTH,
       st.randoms(use_true_random=False))
def test_same_answer_whatever_the_spacing_case_or_invisible_characters(text, trick, zw, rnd):
    if trick == "upper":
        changed = text.upper()
    elif trick == "lower":
        changed = text.lower()
    elif trick == "spaces":
        changed = "   ".join(text.split())
    elif trick == "newlines":
        changed = "\n".join(text.split())
    else:  # scammers hide words from filters with invisible characters: "K​Y​C"
        changed = "".join(ch + (zw if ch.isalpha() and rnd.random() < 0.3 else "") for ch in text)
    assert score(changed) == pytest.approx(score(text), abs=1e-6)


RED_FLAGS = ["Share the OTP you just received.", "Enter your UPI PIN to receive the money.",
             "Your account will be blocked today, click bit.ly/x2", "Pay Rs 99 processing fee to claim your prize."]


@settings(max_examples=60, deadline=None)
@given(st.sampled_from(SAFE + SCAMS), st.sampled_from(RED_FLAGS))
def test_adding_a_red_flag_never_makes_a_message_look_safer(text, flag):
    # On a message that is already a clear scam, extra words dilute its strongest words a little (TF-IDF is
    # length-normalised), so the score may dip slightly. The answer the user sees must never get safer.
    before, after = score(text), score(f"{text} {flag}")
    rank = {Verdict.likely_safe: 0, Verdict.suspicious: 1, Verdict.high_risk: 2}
    assert rank[verdict_for(after)] >= rank[verdict_for(before)]
    assert after >= before - 0.05


@settings(max_examples=60, deadline=None)
@given(st.sampled_from(SCAMS + SAFE), st.randoms(use_true_random=False))
def test_changing_numbers_or_amounts_barely_moves_the_score(text, rnd):
    """A scam with a different phone number or amount is the same scam."""
    changed = re.sub(r"\d", lambda _: str(rnd.randint(0, 9)), text)
    assert abs(score(changed) - score(text)) <= 0.12


# --- The formula itself ---------------------------------------------------------------------
@given(st.floats(0, 1), st.lists(st.text(max_size=3), max_size=12), st.floats(0, 1))
def test_score_stays_in_range_and_a_similar_confirmed_scam_only_raises_it(p, flags, sim):
    base = content_score(p, flags, None)
    assert 0 <= base <= 1
    assert base <= content_score(p, flags, sim) <= 1


@given(st.floats(0, 1), st.floats(0, 1), st.integers(0, 9))
def test_more_suspicious_never_scores_lower(p1, p2, n_flags):
    lo, hi = sorted([p1, p2])
    flags = ["x"] * n_flags
    assert content_score(lo, flags, None) <= content_score(hi, flags, None)
    assert content_score(hi, flags, None) <= content_score(hi, flags + ["y"], None)


def test_random_unseen_text_never_crashes_the_scorer():
    rnd = random.Random(7)
    for _ in range(200):
        junk = "".join(chr(rnd.randint(1, 0x2FFF)) for _ in range(rnd.randint(0, 200)))
        assert 0 <= score(junk) <= 1


# --- What users see -------------------------------------------------------------------------
def test_accuracy_endpoint_is_public_and_hides_live_numbers_until_there_are_enough(client):
    r = client.get("/v1/model/accuracy")
    assert r.status_code == 200
    body = r.json()
    assert body["test"]["scams_caught"]["n"] == len(SCAMS)
    assert "missed_scams" not in body["test"]  # raw messages stay out of the public API
    assert body["live"] == {"answers": 0, "helpful_pct": None, "min_answers": 20}

    client.app.state.feedback_limiter.per_minute = 10**6
    for i in range(20):  # 15 of 20 say "helpful"
        body = {"category": "result", "helpful": i % 4 != 0, "verdict": "high_risk"}
        assert client.post("/v1/feedback", json=body).status_code == 201
    assert client.get("/v1/model/accuracy").json()["live"] == {"answers": 20, "helpful_pct": 75.0, "min_answers": 20}
