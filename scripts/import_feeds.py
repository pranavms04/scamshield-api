"""Refresh scam links from public feeds (see app/services/feeds.py for sources and their terms).

  python -m scripts.import_feeds                     # all feeds, downloaded now
  python -m scripts.import_feeds --only urlhaus
  python -m scripts.import_feeds --only openphish --file feed.txt   # import a file you downloaded yourself

In production this runs every 6 hours (docker-compose.prod.yml `feeds` service, render.yaml cron job).
Exit code 1 if every feed failed, so a scheduler can alert on it."""
import argparse
import asyncio
import logging
import sys
from pathlib import Path

import app.models  # noqa: F401
from app.core.config import get_settings
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.services.feeds import FEEDS, MissingKey, download, prune_expired, upsert_listings

log = logging.getLogger("scamshield.feeds")


async def run(only: list[str], file: Path | None) -> int:
    if get_settings().auto_create_tables:  # SQLite dev mode; production uses Alembic
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    failures = skipped = 0
    for key in only:
        feed = FEEDS[key]
        try:
            text = file.read_text(encoding="utf-8", errors="replace") if file else await download(feed)
            items = feed.parse(text)
            if not items:  # an empty or unreadable download usually means the feed changed its format
                raise ValueError("no entries could be read; the feed may have changed its format")
            async with SessionLocal() as db:
                stats = await upsert_listings(db, items, source=feed.name, kind="feed", ttl_days=feed.ttl_days)
            print(f"{feed.name}: {len(items)} entries read, {stats['added']} new, {stats['refreshed']} refreshed, "
                  f"{stats['invalid']} skipped (not a valid link)")
        except MissingKey as e:
            skipped += 1
            print(f"{feed.name}: skipped ({e})")
        except Exception as e:  # one broken feed shouldn't stop the others
            failures += 1
            print(f"{feed.name}: FAILED ({type(e).__name__}: {e})", file=sys.stderr)
    async with SessionLocal() as db:
        if (n := await prune_expired(db)):
            print(f"removed {n} entries that expired more than 30 days ago")
    await engine.dispose()
    return 1 if failures and failures + skipped == len(only) else 0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", choices=sorted(FEEDS), action="append", help="import just this feed (repeatable)")
    ap.add_argument("--file", type=Path, help="read the feed from a local file instead of downloading (needs --only)")
    a = ap.parse_args()
    if a.file and (not a.only or len(a.only) != 1):
        ap.error("--file needs exactly one --only")
    sys.exit(asyncio.run(run(a.only or sorted(FEEDS), a.file)))


if __name__ == "__main__":
    main()
