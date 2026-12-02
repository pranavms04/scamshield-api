"""One-time setup and background jobs that can run inside the app itself.

Hosts without a shell or paid cron jobs (Render's free plan, for example) can't run `python -m scripts.seed` or a
scheduled feed import, so the app can do both on its own when asked to (off by default):

  BOOTSTRAP_ON_STARTUP=true   load the starter library of known scams if it's empty, and create the first admin
                              from ADMIN_EMAIL / ADMIN_PASSWORD if that account doesn't exist yet. Safe to leave on.
  FEEDS_REFRESH_HOURS=6       refresh public scam-link feeds when the last refresh is older than this.
"""
import asyncio
import contextlib
import logging
from datetime import UTC, datetime, timedelta

import pandas as pd
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import ExternalListing, ScamPattern, User
from app.models.enums import EntityType, Role, ScamType
from app.services.feeds import FEEDS, FeedItem, MissingKey, download, prune_expired, upsert_listings
from app.services.llm import KEYWORD_TO_TYPE

log = logging.getLogger(__name__)
SEED_CSV = "ml/data/seed_messages.csv"


async def ensure_pattern_library(db: AsyncSession, embedder) -> int:
    """Known-scam examples used for "similar to a confirmed scam". Loaded once, only if the table is empty."""
    if (await db.execute(select(ScamPattern.id).limit(1))).first():
        return 0
    scams = pd.read_csv(SEED_CSV).query("label == 1").text.tolist()
    for text, vec in zip(scams, embedder.embed(scams), strict=True):
        stype = next((t for kw, t in KEYWORD_TO_TYPE if kw in text.lower()), ScamType.other)
        db.add(ScamPattern(text=text, scam_type=stype, embedding=vec))
    await db.commit()
    return len(scams)


async def ensure_admin(db: AsyncSession, email: str | None, password: str | None) -> bool:
    """Create the first admin account if it doesn't exist. Never changes an existing account's password."""
    if not email or not password:
        return False
    email = email.strip().lower()
    if len(password) < 12:
        log.error("ADMIN_PASSWORD must be at least 12 characters; admin account not created")
        return False
    if (await db.execute(select(User.id).where(User.email == email))).first():
        return False
    db.add(User(email=email, password_hash=hash_password(password), role=Role.admin, full_name="Admin"))
    await db.commit()
    log.info("created admin account", extra={"extra_fields": {"email": email}})
    return True


# Made-up values only. +1 202-555-01xx numbers are reserved for fiction, so they can't belong to a real person;
# .example domains can never be registered.
DEMO_SOURCE = "ScamShield demo data (test only)"
DEMO_ITEMS = [
    FeedItem(EntityType.phone, "+1 202 555 0143", "fake police (digital arrest)"),
    FeedItem(EntityType.phone, "+1 202 555 0187", "fake electricity officer"),
    FeedItem(EntityType.upi, "scamshield-test@ybl", "fake prize fee"),
    FeedItem(EntityType.url, "sbi-kyc-update.example/login", "phishing"),
]


async def load_demo_data(db: AsyncSession) -> int:
    stats = await upsert_listings(db, DEMO_ITEMS, source=DEMO_SOURCE, kind="trusted", ttl_days=None)
    return stats["added"] + stats["refreshed"]


async def bootstrap(embedder, admin_email: str | None, admin_password: str | None, demo_data: bool = False) -> None:
    async with SessionLocal() as db:
        if (n := await ensure_pattern_library(db, embedder)):
            log.info("loaded known-scam library", extra={"extra_fields": {"patterns": n}})
        await ensure_admin(db, admin_email, admin_password)
        if demo_data:
            log.warning("DEMO_DATA is on: made-up test entries loaded (turn it off in production)",
                        extra={"extra_fields": {"entries": await load_demo_data(db)}})


async def refresh_feeds_if_stale(hours: int) -> None:
    async with SessionLocal() as db:
        last = (await db.execute(select(func.max(ExternalListing.last_seen)).where(ExternalListing.kind == "feed"))).scalar()
        if last is not None and (last if last.tzinfo else last.replace(tzinfo=UTC)) > datetime.now(UTC) - timedelta(hours=hours):
            return
        for feed in FEEDS.values():
            try:
                items = feed.parse(await download(feed))
                if not items:
                    raise ValueError("no entries could be read")
                stats = await upsert_listings(db, items, source=feed.name, kind="feed", ttl_days=feed.ttl_days)
                log.info("feed refreshed", extra={"extra_fields": {"feed": feed.name, **stats}})
            except MissingKey as e:
                log.info("feed skipped", extra={"extra_fields": {"feed": feed.name, "reason": str(e)}})
            except Exception:
                log.exception("feed refresh failed", extra={"extra_fields": {"feed": feed.name}})
        await prune_expired(db)


async def feeds_loop(hours: int) -> None:
    """Checks every 30 minutes; refreshes when stale. On hosts that sleep when idle, it catches up on wake-up."""
    await asyncio.sleep(20)  # let the app finish starting
    while True:
        with contextlib.suppress(Exception):  # never let a feed problem take the app down
            await refresh_feeds_if_stale(hours)
        await asyncio.sleep(1800)
