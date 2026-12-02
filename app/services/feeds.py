"""Import scam numbers, UPI IDs and links from OUTSIDE sources, so a lookup isn't empty on day one.

Two kinds of source:
  * feed    - public phishing/malware link databases, refreshed automatically (scripts/import_feeds.py).
              Entries expire a few days after a feed stops listing them, because phishing links die fast.
  * trusted - lists our team chooses to import, e.g. a police or bank advisory (scripts/import_list.py).

Why not scrape Truecaller, WhoCalled and similar sites: their terms forbid it, their data is unverified crowd
opinion (a number can be flagged by a rival or after a single annoying call), and a public "scam" label on an
innocent person's number does real harm. Only sources whose terms allow reuse are listed here.
"""
import csv
import logging
import os
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Entity, ExternalListing
from app.models.enums import EntityType
from app.services.normalize import normalize

log = logging.getLogger(__name__)
MAX_FEED_BYTES = 50 * 1024 * 1024
CHUNK = 500


@dataclass(frozen=True)
class FeedItem:
    type: EntityType
    value: str                      # raw, normalised on import
    threat: str | None = None
    reference: str | None = None


def parse_openphish(text: str) -> list[FeedItem]:
    """OpenPhish community feed: one phishing URL per line."""
    return [FeedItem(EntityType.url, line.strip(), "phishing", "https://openphish.com/")
            for line in text.splitlines() if line.strip() and not line.startswith("#")]


def parse_urlhaus(text: str) -> list[FeedItem]:
    """URLhaus CSV export (abuse.ch): id,dateadded,url,url_status,last_online,threat,tags,urlhaus_link,reporter.
    Lines starting with # are comments. Links already marked offline are skipped."""
    items = []
    for line in text.splitlines():  # splitlines also handles stray \r, which made csv.reader raise (found by fuzzing)
        if not line.strip() or line.startswith("#"):
            continue
        try:
            row = next(csv.reader([line]))
        except (csv.Error, StopIteration):  # one malformed line must not stop the whole import
            continue
        if len(row) < 8 or not row[2] or row[3].strip().lower() == "offline":
            continue
        threat = (row[5] or "malware").replace("_", " ")[:40]
        items.append(FeedItem(EntityType.url, row[2], threat, row[7] or "https://urlhaus.abuse.ch/"))
    return items


class MissingKey(Exception):
    """The feed needs a (free) key that isn't configured; skipped, not failed."""


@dataclass(frozen=True)
class Feed:
    name: str            # shown to users: "Listed by OpenPhish"
    url: str             # may contain {key}
    parse: Callable[[str], list[FeedItem]]
    ttl_days: int        # how long an entry stays active after the feed last listed it
    terms: str           # keep reuse terms next to the source, so they're checked when adding one
    key_env: str | None = None  # environment variable holding the feed's key, if it needs one

    def resolved_url(self) -> str:
        if not self.key_env:
            return self.url
        key = os.getenv(self.key_env, "").strip()
        if not key:
            raise MissingKey(f"set {self.key_env} (free key from https://auth.abuse.ch/) to use {self.name}")
        return self.url.format(key=key)


FEEDS: dict[str, Feed] = {
    # The old public download (downloads/csv_online/) returns 410 Gone since abuse.ch moved exports behind a free key.
    "urlhaus": Feed("URLhaus", "https://urlhaus-api.abuse.ch/v2/files/exports/{key}/recent.csv", parse_urlhaus, 7,
                    "Free under abuse.ch fair-use terms; commercial use may need their paid plan. Free key: auth.abuse.ch",
                    key_env="URLHAUS_AUTH_KEY"),
    "openphish": Feed("OpenPhish", "https://openphish.com/feed.txt", parse_openphish, 7,
                      "Community feed: free; check openphish.com terms for commercial use."),
}


async def download(feed: Feed) -> str:
    url = feed.resolved_url()
    async with httpx.AsyncClient(timeout=60, follow_redirects=True,
                                 headers={"User-Agent": "ScamShield feed importer"}) as client:
        async with client.stream("GET", url) as r:
            r.raise_for_status()
            body = bytearray()
            async for chunk in r.aiter_bytes():
                body += chunk
                if len(body) > MAX_FEED_BYTES:
                    raise ValueError(f"{feed.name} feed is larger than {MAX_FEED_BYTES // 1_000_000} MB")
    return body.decode("utf-8", errors="replace")


def _chunks(seq: list, n: int = CHUNK) -> Iterable[list]:
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


async def upsert_listings(db: AsyncSession, items: list[FeedItem], *, source: str, kind: str,
                          ttl_days: int | None, now: datetime | None = None) -> Counter:
    """Add or refresh listings. Values are normalised exactly like user input, so "https://www.Evil.com/login/"
    matches what someone pastes as "evil.com/login". Returns counts: added, refreshed, invalid."""
    now = now or datetime.now(UTC)
    expires = now + timedelta(days=ttl_days) if ttl_days else None
    stats: Counter = Counter()
    wanted: dict[tuple[EntityType, str], FeedItem] = {}
    for it in items:
        v = normalize(it.type, it.value)
        if v is None or len(v) > 500:
            stats["invalid"] += 1
            continue
        wanted.setdefault((it.type, v), it)

    for etype in EntityType:
        keys = [v for (t, v) in wanted if t == etype]
        for chunk in _chunks(keys):
            entities = {e.value: e for e in (await db.execute(
                select(Entity).where(Entity.type == etype, Entity.value.in_(chunk)))).scalars()}
            for v in chunk:
                if v not in entities:
                    entities[v] = Entity(type=etype, value=v)
                    db.add(entities[v])
            await db.flush()
            ids = {e.id: v for v, e in entities.items()}
            existing = {x.entity_id: x for x in (await db.execute(select(ExternalListing).where(
                ExternalListing.entity_id.in_(ids), ExternalListing.source == source))).scalars()}
            for eid, v in ids.items():
                it = wanted[(etype, v)]
                if (row := existing.get(eid)):
                    row.last_seen, row.expires_at = now, expires
                    row.threat, row.reference, row.kind = it.threat, it.reference, kind
                    stats["refreshed"] += 1
                else:
                    db.add(ExternalListing(entity_id=eid, source=source, kind=kind, threat=it.threat,
                                           reference=it.reference, last_seen=now, expires_at=expires))
                    stats["added"] += 1
            await db.commit()
    return stats


async def prune_expired(db: AsyncSession, older_than_days: int = 30, now: datetime | None = None) -> int:
    """Expired entries already stop counting; this deletes ones that expired long ago to keep the table small."""
    cutoff = (now or datetime.now(UTC)) - timedelta(days=older_than_days)
    result = await db.execute(delete(ExternalListing).where(ExternalListing.expires_at < cutoff))
    await db.commit()
    return result.rowcount or 0
