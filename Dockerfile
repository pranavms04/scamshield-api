# One image = API + website. Build:  docker build -t scamshield .

# ---- 1. build the React web app ----
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- 2. install Python deps into a virtualenv ----
FROM python:3.12-slim AS builder
WORKDIR /app
RUN python -m venv /venv
ENV PATH="/venv/bin:$PATH"
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ---- 3. runtime: small image, non-root user ----
FROM python:3.12-slim
WORKDIR /app
ENV PATH="/venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 WEB_DIST_DIR=/app/web
COPY --from=builder /venv /venv
COPY alembic.ini pyproject.toml ./
COPY alembic ./alembic
COPY app ./app
COPY ml ./ml
COPY scripts ./scripts
COPY --from=web /web/dist ./web
RUN python -m ml.train && mkdir -p /app/ml/live && useradd --create-home appuser && chown -R appuser /app
USER appuser
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/health')"
# Apply migrations, then serve. The app reads the real client IP itself from X-Forwarded-For, trusting only the last
# TRUSTED_PROXY_HOPS entries (see app/core/net.py), so the login lockout and rate limiter can't be bypassed with a
# spoofed header. We deliberately do NOT pass --forwarded-allow-ips='*': that made uvicorn trust the first (client-
# supplied) X-Forwarded-For entry, letting anyone fake their IP.
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WEB_CONCURRENCY:-1}"]
