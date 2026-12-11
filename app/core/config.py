import os
from functools import lru_cache
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Every setting can be overridden by an environment variable of the same name."""

    app_name: str = "ScamShield API"
    environment: Literal["dev", "test", "prod"] = "dev"

    database_url: str = "sqlite+aiosqlite:///./scamshield.db"
    auto_create_tables: bool = True  # dev convenience; prod uses Alembic

    jwt_secret: str = "dev-only-secret-change-me-in-production-please"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 60
    # "Keep me signed in": a device stays signed in until sign-out, as long as it's used at least this often
    refresh_token_days: int = 30

    embedder: Literal["hashing", "sentence-transformers"] = "hashing"
    embedding_dim: int = 384

    llm_provider: Literal["ollama", "rules"] = "rules"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.2:3b"
    llm_timeout_seconds: float = 20.0

    rate_limit_per_minute: int = 60
    guest_checks_per_minute: int = 10   # checks/lookups without an account, per IP

    # Link checks (app/services/link_intel.py): domain age + short-link expansion online; Google Safe Browsing only
    # with a key (free for non-commercial use, console.cloud.google.com -> "Safe Browsing API")
    link_checks_network: bool = True
    google_safe_browsing_key: str = ""

    # Hosting
    cors_origins: list[str] = ["*"]  # e.g. ["https://scamshield.example.in"]; not needed when the web app is served by this API
    # Reverse proxies in front of the app. Per-IP rate limits and the login/reset guards read the real client IP from
    # the last N entries of X-Forwarded-For; set to the number of trusted proxies (1 on Render, behind Caddy/nginx).
    # 0 (dev) trusts no header and uses the socket peer. Never leave this larger than your actual proxy depth, or
    # callers can spoof their IP and bypass the limits.
    trusted_proxy_hops: int = 0
    web_dist_dir: str = "frontend/dist"  # built React app; served at / when the folder exists
    docs_enabled: bool = True  # Swagger UI at /docs
    check_cache_seconds: int = 300

    # Public address of the website; used in links inside emails (password reset)
    public_url: str = "http://localhost:5173"
    # Who users contact about their data (shown on the Privacy page; required by India's DPDP Act)
    contact_email: str = ""
    grievance_officer: str = ""

    # Email. "console" writes emails to the log (development). "smtp" works with any provider that offers SMTP:
    # Brevo, Resend, Zoho, Amazon SES, Gmail (app password)...
    mail_provider: Literal["console", "smtp"] = "console"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_security: Literal["starttls", "ssl", "none"] = "starttls"
    mail_from: str = "ScamShield <no-reply@localhost>"
    reset_token_minutes: int = 30

    # Retrained model and its accuracy report (scripts/retrain.py). Mount this folder as a volume in production so
    # a retrained model survives redeploys; when it's empty the app uses the model built into the image.
    model_dir: str = "ml/live"

    # For hosts without a shell or cron (e.g. Render free): see app/services/bootstrap.py
    bootstrap_on_startup: bool = False
    admin_email: str = ""
    admin_password: str = ""
    feeds_refresh_hours: int = 0   # 0 = off (use scripts/import_feeds.py on a schedule instead)
    # TEST deployments only: load a few made-up scam numbers/UPI IDs/links so every feature can be tried at once.
    # Shown to users as "ScamShield demo data (test only)". Never turn on in production.
    demo_data: bool = False

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("database_url")
    @classmethod
    def async_driver(cls, v: str) -> str:
        """Hosting providers hand out postgres:// or postgresql:// URLs; SQLAlchemy async needs +asyncpg."""
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+asyncpg://" + v[len(prefix):]
        return v

    @model_validator(mode="after")
    def no_default_secret_in_prod(self):
        if self.environment == "prod" and (self.jwt_secret.startswith(("dev-only", "change-me")) or len(self.jwt_secret) < 32):
            raise ValueError("Set JWT_SECRET to a random string of at least 32 characters in production")
        return self

    @model_validator(mode="after")
    def hosting_defaults(self):
        # Render (and some other hosts) tell the app its public address; use it for email links if PUBLIC_URL isn't set
        if self.public_url == "http://localhost:5173" and os.getenv("RENDER_EXTERNAL_URL"):
            self.public_url = os.environ["RENDER_EXTERNAL_URL"]
        # On Render there's exactly one proxy in front; trust one hop unless the operator set it explicitly.
        if os.getenv("TRUSTED_PROXY_HOPS") is None and os.getenv("RENDER_EXTERNAL_URL"):
            self.trusted_proxy_hops = 1
        return self

    @property
    def smtp_ready(self) -> bool:
        """SMTP chosen AND configured. If SMTP_HOST is missing the app still starts (a first test deploy often has no
        email provider yet) and falls back to logging emails; "Forgot password" then tells people whom to contact."""
        return self.mail_provider == "smtp" and bool(self.smtp_host)

    @property
    def email_enabled(self) -> bool:
        """Can we actually deliver email? (console only logs it, which is fine in development)"""
        return self.smtp_ready or self.environment != "prod"


@lru_cache
def get_settings() -> Settings:
    return Settings()
