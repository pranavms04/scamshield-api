"""The /check pipeline: combine every signal into one explainable risk score."""
import asyncio
import hashlib
import json
import time

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CheckLog
from app.models.enums import EntityType, Verdict
from app.schemas.check import CheckRequest, CheckResponse, Signals
from app.services.classifier import ScamClassifier
from app.services.embeddings import Embedder
from app.services.link_intel import LinkIntel
from app.services.llm import Explainer
from app.services.normalize import extract_entities, normalize
from app.services.reputation import get_reputation
from app.services.rules import rule_flags
from app.services.similarity import find_similar

# Weights for the content-based score. Tune these with labelled data (see Lesson 5).
W_CLASSIFIER, W_RULES, W_SIMILAR = 0.55, 0.25, 0.20


def input_hash(req: CheckRequest) -> str:
    payload = json.dumps(req.model_dump(exclude={"explain"}), sort_keys=True)
    return hashlib.sha256(payload.encode()).hexdigest()


def content_score(classifier_p: float, flags: list[str], similarity: float | None) -> float:
    """Score from the message text alone. Shared by the API and ml/evaluate.py, so the reported accuracy
    is measured on exactly the formula users get.

    A close match to a confirmed scam can only RAISE the score. Without one (always the case on a new site),
    the classifier and rules decide alone instead of losing W_SIMILAR of the scale, which used to cap
    message-only scores at 0.8 and made "Scam alert" almost unreachable."""
    base = (W_CLASSIFIER * classifier_p + W_RULES * min(1.0, len(flags) / 3)) / (W_CLASSIFIER + W_RULES)
    if similarity is None:
        return base
    return max(base, (1 - W_SIMILAR) * base + W_SIMILAR * similarity)


def verdict_for(score: float) -> Verdict:
    return Verdict.high_risk if score >= 0.7 else Verdict.suspicious if score >= 0.4 else Verdict.likely_safe


class RiskEngine:
    def __init__(self, classifier: ScamClassifier, embedder: Embedder, explainer: Explainer, links: LinkIntel | None = None):
        self.classifier, self.embedder, self.explainer = classifier, embedder, explainer
        self.links = links or LinkIntel(network=False)

    async def check(self, db: AsyncSession, req: CheckRequest) -> CheckResponse:
        started = time.perf_counter()
        text = req.message or ""

        # 1. Entities: from the message + any passed explicitly
        entities = extract_entities(text) if text else {}
        for etype, raw in [(EntityType.phone, req.phone), (EntityType.upi, req.upi_id), (EntityType.url, req.url)]:
            if raw and (v := normalize(etype, raw)) and v not in entities.get(etype, []):
                entities.setdefault(etype, []).append(v)

        # 2. Warning signs in each link (offline signs + domain age, short-link target, Google if configured)
        link_checks = list(await asyncio.gather(*(self.links.assess(u) for u in entities.get(EntityType.url, []))))
        # A short link hiding a known scam site counts as that site
        for lc in link_checks:
            if lc.expanded_to and lc.expanded_to not in entities[EntityType.url]:
                entities[EntityType.url].append(lc.expanded_to)
        link_score = max((lc.score for lc in link_checks), default=0.0)

        # 3. Reputation of each entity (crowd-sourced, moderator-verified reports, outside lists)
        reputation = [await get_reputation(db, t, v) for t, vals in entities.items() for v in vals]
        rep_score = max((r.reputation_score for r in reputation), default=0.0)

        # 4. Content signals (only if there is message text)
        flags, clf_p, similar, text_score = [], None, [], 0.0
        if text:
            flags = rule_flags(text)
            clf_p = round(self.classifier.predict_proba(text), 3)
            similar = await find_similar(db, self.embedder.embed([text])[0])
            text_score = content_score(clf_p, flags, similar[0].similarity if similar else None)

        # 5. A confirmed-scam number, or a clearly fake link, is high risk even if the message looks innocent
        score = round(max(rep_score, text_score, link_score), 3)
        verdict = verdict_for(score)

        explanation = None
        if req.explain and (text or score >= 0.4):
            # The link's own warning signs are reasons too ("Uses the name ICICI but isn't the official website"),
            # so they go into the red flags and help pick the scam type
            link_labels = list(dict.fromkeys(sg.label for lc in link_checks for sg in lc.signs))
            # The generic "log in, verify, update KYC" sign mentions KYC; don't let it decide the scam type
            typing_labels = [sg.label for lc in link_checks for sg in lc.signs if sg.code != "sensitive_words"]
            basis = " ".join([text or " ".join(v for vals in entities.values() for v in vals), *typing_labels])
            explanation = await self.explainer.explain(basis, flags + link_labels, score)

        return CheckResponse(
            risk_score=score, verdict=verdict, detected_entities=entities,
            signals=Signals(classifier_probability=clf_p, rule_flags=flags, reputation=reputation, similar_scams=similar,
                            link_checks=link_checks),
            explanation=explanation, latency_ms=int((time.perf_counter() - started) * 1000),
        )


async def log_check(db: AsyncSession, req_hash: str, resp: CheckResponse,
                    api_key_id: int | None, user_id: int | None) -> None:
    db.add(CheckLog(
        api_key_id=api_key_id, user_id=user_id, input_hash=req_hash, risk_score=resp.risk_score,
        verdict=resp.verdict, scam_type=resp.explanation.scam_type if resp.explanation else None,
        latency_ms=resp.latency_ms, cached=resp.cached,
    ))
    await db.commit()
