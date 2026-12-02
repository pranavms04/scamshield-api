"""In-app setup for hosts without a shell or cron (Render free): first admin, scam library, feed refresh."""
import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.db.session import SessionLocal
from app.models import ExternalListing, ScamPattern, User
from app.models.enums import EntityType, Role
from app.services import bootstrap as b
from app.services.embeddings import HashingEmbedder
from app.services.feeds import FeedItem, upsert_listings


def run(fn):
    async def go():
        async with SessionLocal() as db:
            return await fn(db)
    return asyncio.run(go())


def test_first_admin_is_created_once_and_never_overwritten(client):
    assert run(lambda db: b.ensure_admin(db, "Owner@Example.com", "short")) is False           # too short
    assert run(lambda db: b.ensure_admin(db, "Owner@Example.com", "A-long-enough-pass-1")) is True
    assert run(lambda db: b.ensure_admin(db, "owner@example.com", "Another-long-pass-2")) is False  # already exists
    assert run(lambda db: b.ensure_admin(db, None, None)) is False
    role = run(lambda db: db.scalar(select(User.role).where(User.email == "owner@example.com")))
    assert role == Role.admin
    # the original password still works: the second call didn't change it
    r = client.post("/v1/auth/login", data={"username": "owner@example.com", "password": "A-long-enough-pass-1"})
    assert r.status_code == 200


def test_scam_library_loads_only_when_empty(client):
    first = run(lambda db: b.ensure_pattern_library(db, HashingEmbedder()))
    assert first > 50
    assert run(lambda db: b.ensure_pattern_library(db, HashingEmbedder())) == 0
    assert run(lambda db: db.scalar(select(func.count(ScamPattern.id)))) == first


def test_feed_refresh_skips_when_fresh_and_survives_a_broken_feed(client, monkeypatch):
    calls = []

    async def fake_download(feed):
        calls.append(feed.name)
        if feed.name == "URLhaus":
            raise RuntimeError("feed down")
        return "https://fresh-phish.example/login\n"
    monkeypatch.setattr(b, "download", fake_download)

    asyncio.run(b.refresh_feeds_if_stale(6))
    assert sorted(calls) == ["OpenPhish", "URLhaus"]                 # one failing feed doesn't stop the other
    assert run(lambda db: db.scalar(select(func.count(ExternalListing.id)))) == 1

    calls.clear()
    asyncio.run(b.refresh_feeds_if_stale(6))
    assert calls == []                                               # refreshed less than 6 hours ago: nothing to do

    old = datetime.now(UTC) - timedelta(hours=7)
    run(lambda db: upsert_listings(db, [FeedItem(EntityType.url, "fresh-phish.example/login")],
                                   source="OpenPhish", kind="feed", ttl_days=7, now=old))
    asyncio.run(b.refresh_feeds_if_stale(6))
    assert "OpenPhish" in calls                                      # stale again: refreshes


def test_hosting_defaults(monkeypatch):
    from app.core.config import Settings
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://scamshield-test.onrender.com")
    s = Settings(environment="test", mail_provider="smtp", smtp_host="")
    assert s.public_url == "https://scamshield-test.onrender.com"    # reset links point at the real site
    assert s.smtp_ready is False                                      # no crash without an email provider
    assert Settings(environment="test", public_url="https://my.domain").public_url == "https://my.domain"
    prod = Settings(environment="prod", jwt_secret="x" * 40, mail_provider="smtp", smtp_host="")
    assert prod.smtp_ready is False and prod.email_enabled is False


def test_demo_data_makes_the_test_values_scam_alerts(client):
    from tests.conftest import register_and_login
    assert run(b.load_demo_data) == 4
    assert run(b.load_demo_data) == 4  # reloading refreshes, no duplicates
    assert run(lambda db: db.scalar(select(func.count(ExternalListing.id)))) == 4
    h = register_and_login(client)
    for t, v in [("phone", "+1 202-555-0143"), ("phone", "+1 202 555 0187"), ("upi", "scamshield-test@ybl"),
                 ("url", "https://sbi-kyc-update.example/login")]:
        r = client.get("/v1/entities/lookup", params={"type": t, "value": v}, headers=h).json()
        assert r["reputation_score"] == 0.95, v
        assert r["listings"][0]["source"] == "ScamShield demo data (test only)"
    msg = "Your electricity will be disconnected tonight. Call officer +1 202-555-0187 immediately."
    assert client.post("/v1/check", json={"message": msg}, headers=h).json()["verdict"] == "high_risk"
    assert client.post("/v1/check", json={"upi_id": "scamshield-test@ybl"}, headers=h).json()["verdict"] == "high_risk"


def test_health_answers_head_requests(client):
    # Render and uptime monitors probe with HEAD; a 405 there can look like downtime
    r = client.head("/health")
    assert r.status_code == 200 and r.content == b""
