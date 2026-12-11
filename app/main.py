import asyncio
import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

import app.models  # noqa: F401  (registers all tables on Base.metadata)
from app.api import account, accuracy, analytics, auth, check, feedback, reports
from app.core.config import get_settings
from app.core.logging import setup_logging
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.services.bootstrap import bootstrap, feeds_loop
from app.services.cache import TTLCache
from app.services.classifier import ScamClassifier
from app.services.embeddings import build_embedder
from app.services.link_intel import LinkIntel
from app.services.llm import build_explainer
from app.services.login_guard import LoginGuard
from app.services.mailer import build_mailer
from app.services.ratelimit import SlidingWindowLimiter
from app.services.risk import RiskEngine
from app.services.web_seo import WebSeo

log = logging.getLogger("scamshield")


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    setup_logging()
    if s.auto_create_tables:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    # Load heavy objects ONCE, not per request
    app.state.embedder = build_embedder(s.embedder, s.embedding_dim)
    app.state.risk_engine = RiskEngine(
        classifier=ScamClassifier.load_or_train(),
        embedder=app.state.embedder,
        explainer=build_explainer(s.llm_provider, s.ollama_url, s.ollama_model, s.llm_timeout_seconds),
        links=LinkIntel(network=s.link_checks_network, google_key=s.google_safe_browsing_key),
    )
    app.state.limiter = SlidingWindowLimiter(s.rate_limit_per_minute)
    app.state.guest_limiter = SlidingWindowLimiter(s.guest_checks_per_minute)
    app.state.check_cache = TTLCache(s.check_cache_seconds)
    app.state.feedback_limiter = SlidingWindowLimiter(5)  # 5 feedback messages per minute per user/IP
    app.state.login_guard = LoginGuard(max_failures=5, window_seconds=900)  # per account
    app.state.login_ip_guard = LoginGuard(max_failures=30, window_seconds=900)  # per IP (shared NATs are common)
    app.state.mailer = build_mailer(s)
    app.state.reset_ip_limiter = SlidingWindowLimiter(10)  # forgot/reset password requests per minute per IP
    app.state.reset_email_guard = LoginGuard(max_failures=3, window_seconds=3600,
                                             message="We've already sent a few reset emails to this address. "
                                                     "Please check your inbox and spam folder, or try again in an hour.")
    if s.environment == "prod" and not s.email_enabled:
        log.warning("Email isn't set up (MAIL_PROVIDER=smtp + SMTP_HOST): password reset emails cannot be delivered")
    if s.bootstrap_on_startup:
        await bootstrap(app.state.embedder, s.admin_email, s.admin_password, demo_data=s.demo_data)
    feeds_task = asyncio.create_task(feeds_loop(s.feeds_refresh_hours)) if s.feeds_refresh_hours > 0 else None
    # One plain log line saying whether Google Safe Browsing works (asks Google about its own test page)
    if s.google_safe_browsing_key:
        gsb_task = asyncio.create_task(app.state.risk_engine.links.log_self_test())  # noqa: RUF006
        app.state.background = [gsb_task]
    else:
        log.info("Google Safe Browsing: off (GOOGLE_SAFE_BROWSING_KEY is not set)")
    log.info("startup complete", extra={"extra_fields": {"env": s.environment, "llm": s.llm_provider}})
    yield
    if feeds_task:
        feeds_task.cancel()
    await engine.dispose()


app = FastAPI(
    title="ScamShield API",
    version="1.0.0",
    description="Detect scam SMS, phone numbers, UPI IDs and links. Crowd-sourced reports + ML + LLM explanations.",
    lifespan=lifespan,
    docs_url="/docs" if get_settings().docs_enabled else None,
    redoc_url=None,
)
# Compress text (the app's script is ~640 KB raw, ~175 KB compressed): faster first load on slow mobile networks
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origins, allow_methods=["*"], allow_headers=["*"])

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


@app.middleware("http")
async def request_logging(request: Request, call_next):
    # Echo a caller-supplied request id for tracing, but only safe characters and a sane length (it's reflected into
    # the response header and the logs): anything else gets our own generated id.
    raw_rid = request.headers.get("X-Request-ID", "")
    rid_ok = 0 < len(raw_rid) <= 64 and raw_rid.isascii() and raw_rid.replace("-", "").replace("_", "").isalnum()
    request_id = raw_rid if rid_ok else uuid.uuid4().hex[:12]
    started = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    for k, v in SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    # Behind Render's HTTPS proxy: tell browsers to always use HTTPS
    if request.headers.get("x-forwarded-proto") == "https":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    # Built files have a content hash in their name, so they can be cached for a year
    if request.url.path.startswith("/assets/") and response.status_code == 200:
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    log.info("request", extra={"extra_fields": {
        "request_id": request_id, "method": request.method, "path": request.url.path,
        "status": response.status_code, "ms": round((time.perf_counter() - started) * 1000, 1)}})
    return response


def _field(loc) -> str:
    parts = [str(p) for p in loc if p not in ("body", "query", "path", "header", "form")]
    return ".".join(parts) or "request"


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    """One readable 422 format everywhere: {"detail": "...", "errors": [{"field", "message", "type"}]}."""
    errors = []
    for e in exc.errors():
        msg = str(e.get("msg", "Invalid value")).removeprefix("Value error, ")
        errors.append({"field": _field(e.get("loc", ())), "message": msg, "type": e.get("type", "value_error")})
    return JSONResponse(status_code=422, content={"detail": "Validation failed", "errors": errors})


for r in (auth.router, reports.router, check.router, analytics.router, feedback.router, accuracy.router, account.router):
    app.include_router(r)


# HEAD too: hosts and uptime monitors check with HEAD, and a 405 there can look like the site is down
@app.api_route("/health", methods=["GET", "HEAD"], tags=["ops"])
async def health():
    async with SessionLocal() as db:
        await db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


# --- Web app ------------------------------------------------------------------
# In production the built React app (frontend/dist) is served from this same server, so the site and
# the API share one domain: no CORS, one container, one TLS certificate.
WEB_DIST = Path(get_settings().web_dist_dir)
API_PREFIXES = ("v1/", "health", "docs", "openapi.json")

if (WEB_DIST / "index.html").is_file():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")

    seo = WebSeo(WEB_DIST, get_settings().public_url) if (WEB_DIST / "seo.json").is_file() else None

    if seo:
        @app.api_route("/robots.txt", methods=["GET", "HEAD"], include_in_schema=False)
        async def robots_txt():
            return PlainTextResponse(seo.robots_txt(), headers={"Cache-Control": "public, max-age=3600"})

        @app.api_route("/sitemap.xml", methods=["GET", "HEAD"], include_in_schema=False)
        async def sitemap_xml():
            return Response(seo.sitemap_xml(), media_type="application/xml",
                            headers={"Cache-Control": "public, max-age=3600"})

        @app.api_route("/llms.txt", methods=["GET", "HEAD"], include_in_schema=False)
        async def llms_txt():
            return PlainTextResponse(seo.llms_txt(), media_type="text/markdown; charset=utf-8",
                                     headers={"Cache-Control": "public, max-age=3600"})

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def web_app(path: str):
        if path.startswith(API_PREFIXES):
            raise HTTPException(404, "Not found")
        file = (WEB_DIST / path).resolve()
        if path and path != "index.html" and file.is_file() and file.is_relative_to(WEB_DIST.resolve()):
            return FileResponse(file)  # favicon.svg, og-image.png, ...
        # Any other path is a page of the single-page app: its own title, description and preview tags,
        # and a real 404 for unknown pages (the app still shows its friendly "not found" page)
        if seo:
            html, status = seo.page(path)
            return HTMLResponse(html, status_code=status, headers={"Cache-Control": "no-cache"})
        return FileResponse(WEB_DIST / "index.html", headers={"Cache-Control": "no-cache"})
