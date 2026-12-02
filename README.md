# ScamShield API

**Scam detection API for India.** Send a suspicious SMS/WhatsApp message, phone number, UPI ID or link, and get back a risk score, the likely scam type, the red flags, and a plain-language explanation.

Built with **FastAPI · PostgreSQL + pgvector · SQLAlchemy 2.0 (async) · Alembic · scikit-learn · Ollama (local LLM) · Docker · GitHub Actions**. Runs entirely on free, local tools.

## Why

UPI, KYC, fake-job and "parcel held at customs" scams target millions of Indian phone users. ScamShield combines four signals into one explainable score:

| Signal | How |
|---|---|
| Crowd reputation | Citizens report numbers/UPI IDs/links; moderators verify; reputation = saturating function of verified reports |
| ML classifier | TF-IDF (word + char n-grams) + Logistic Regression |
| Red-flag rules | Regex rules for urgency, OTP/PIN requests, KYC, shortened links, impersonation |
| Similar known scams | Sentence embeddings + pgvector cosine search (HNSW index) |

An LLM (Ollama, local) turns the signals into advice. If the LLM is down, the API falls back to a rule-based explanation instead of failing.

## Architecture

```
Client app ──X-API-Key──▶ FastAPI ──▶ RiskEngine ──┬─▶ Entity extraction + normalisation
Citizen/Moderator ─JWT──▶   │                       ├─▶ Reputation (SQL aggregates)
                            │                       ├─▶ Classifier (scikit-learn)
                            │                       ├─▶ Similar scams (pgvector)
                            │                       └─▶ Explanation (Ollama ▸ rules fallback)
                            ├─▶ Rate limiter · TTL cache · JSON logs · audit log (hashed input)
                            └─▶ PostgreSQL 16 + pgvector  (Alembic migrations)
```

## Endpoints

| Method | Path | Who |
|---|---|---|
| POST | `/v1/auth/register` (name, email, mobile, password, state, city, terms), `/v1/auth/login` (email or mobile) | anyone |
| GET/PATCH | `/v1/auth/me` · POST `/v1/auth/change-password` (returns a fresh token; other devices signed out) | logged-in user |
| POST | `/v1/auth/forgot-password` (same reply whether or not the account exists) · `/v1/auth/reset-password` | anyone |
| POST | `/v1/auth/refresh` (swap the HttpOnly refresh cookie for a new access token) · `/v1/auth/logout` | browser with a session cookie |
| POST | `/v1/auth/logout-all` · GET `/v1/auth/me/export` · POST `/v1/auth/delete-account` | logged-in user |
| GET | `/v1/site` (contact email, whether reset emails can be sent) | anyone |
| POST/GET/DELETE | `/v1/api-keys` | logged-in user |
| POST | `/v1/check` | API key or user |
| GET | `/v1/entities/lookup` | API key or user |
| POST/GET | `/v1/reports`, `/v1/reports/mine` | citizen |
| GET/POST | `/v1/moderation/reports`, `.../{id}/decision` | moderator, admin |
| GET | `/v1/analytics/trending`, `/scam-types`, `/daily-checks` | moderator, admin |
| POST | `/v1/feedback` · GET `/v1/feedback`, `/v1/feedback/summary` | anyone · moderator, admin |
| GET | `/v1/model/accuracy` (held-out test results + live "was this helpful?" rate) | anyone |
| GET | `/health` | anyone |

Interactive docs: `http://localhost:8000/docs`

## Run it

**Quick (SQLite, no Docker):**
```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
python -m ml.train          # trains the classifier, prints CV metrics
python -m scripts.seed      # demo users + scam patterns
fastapi dev app/main.py
```

**Full stack (PostgreSQL + pgvector + Ollama):**
```bash
docker compose up -d --build
docker compose exec ollama ollama pull llama3.2:3b
docker compose exec api python -m scripts.seed
```

Demo logins: `moderator@scamshield.dev` / `admin@scamshield.dev`, password `ChangeMe123!`.

## Deploy

See **[DEPLOY.md](DEPLOY.md)**: a free test deployment on Render in about 15 minutes (`render.yaml`), then production
on your own server (HTTPS, daily backups) or paid Render, with a launch checklist. Users stay signed in until they sign
out (rotating HttpOnly refresh cookie; see "Sessions" there).

## Web app

A React + TypeScript frontend lives in [`frontend/`](frontend): landing page, sign-up/sign-in, message check with an
explainable verdict, number/UPI/link lookup, scam reporting, "My reports", a moderator review queue, insights charts,
API-key management and profile settings.

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173, forwards /v1 to the API on :8000
```

Start the API first (either way from "Run it" above). `npm run build` writes a static build to `frontend/dist`.

Design: paper-and-ink palette with one navy brand colour; risk colours always come with a text label and icon;
IBM Plex Sans/Mono; WCAG AA contrast, visible focus, keyboard-friendly, reduced-motion aware, mobile-first.

## Test

```bash
pytest -q        # ~150 tests incl. fuzzing and model-quality checks, ~25 s, no network needed
ruff check .
cd frontend && npm test
```

## Where warnings come from

1. **Reports confirmed by moderators** (community).
2. **Public scam-link feeds**: URLhaus and OpenPhish, refreshed every 6 hours (`scripts/import_feeds.py`).
3. **Trusted lists** a moderator imports, e.g. police advisories (`scripts/import_list.py`).
4. **The message itself**: classifier + rules + similarity to confirmed scams.

Every outside listing keeps its source and expiry, and the site names the source in the result. Numbers can be
Indian or international (`+1 912 642 9003`). The classifier can be retrained on confirmed reports with
`scripts/retrain.py`, which only saves a model that is at least as accurate on the held-out test set.
See [DEPLOY.md](DEPLOY.md#scam-data-from-outside-sources).

## How accurate is it?

Measured on a **held-out test set** (`ml/data/eval_messages.csv`, 96 messages the model never trains on, 25 of them
deliberately tricky) with the same scoring formula the API uses:

```bash
python -m ml.evaluate     # prints the numbers, misses and false alarms; writes ml/eval_report.json
```

| | Result | 95% range |
|---|---|---|
| Scams warned about ("Be careful" or "Scam alert") | 34 / 41 (83%) | 69–92% |
| Normal messages wrongly warned about | 7 / 55 (13%) | 6–24% |
| Normal messages wrongly marked "Scam alert" | 0 / 55 | 0–7% |

Clever scams without the usual tricks are caught less often (3 of 7). The test set is small and hand-written, so the
ranges matter; real labelled messages (moderator-verified reports) should replace it over time.
`tests/test_model_quality.py` fails CI if accuracy drops below set floors, if the published report can't be reproduced,
if test messages leak into training data, or if simple tricks (spacing, letter case, invisible characters, a different
phone number) change the verdict. The site shows these numbers to users at `/accuracy`, next to the live
"Was this result helpful?" rate.

CI (GitHub Actions) runs lint and tests, applies the migrations up/down/up on real PostgreSQL + pgvector, and builds the Docker image.

## Design decisions

- **Hash, don't store:** API keys are stored as SHA-256 hashes; `/check` logs store a hash of the input, never the private message.
- **Normalise entities:** `+91 98765-43210` and `09876543210` map to one row, enforced by a unique constraint.
- **Row locks for moderation:** `SELECT … FOR UPDATE` stops two moderators deciding the same report.
- **Strict validation:** unknown fields are rejected (no `"role": "admin"` on sign-up), strong-password rules, Indian mobile/state checks, NUL bytes blocked, ids bounded to 32-bit, one 422 format `{detail, errors[{field, message, type}]}`.
- **Login lockout:** 5 wrong passwords per account (30 per IP) in 15 min → 429; constant-time response for unknown accounts.
- **Graceful degradation:** if the LLM is unavailable, the API still answers using the rule-based explanation.
- **Swappable components:** embedder and explainer sit behind interfaces, so tests run offline in seconds.

## Roadmap

Redis-backed rate limit and cache · Celery/ARQ worker for ingestion · Hindi/Malayalam support with multilingual embeddings · webhook alerts for B2B clients · a Flutter app as the client.
# scamshield-api
