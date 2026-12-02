"""Import a TRUSTED list of scam numbers, UPI IDs and links, e.g. from a police or bank advisory.

  python -m scripts.import_list advisory.csv --source "Kerala Police advisory, Nov 2026" \
      --reference https://example.gov.in/advisory.pdf [--days 180] [--dry-run]

The CSV needs a header with `type,value` (type = phone, upi or url) and may add `threat` and `reference` columns.
Everything imported shows up as "Listed by <source>" and gives a Scam alert, so only import lists you have
checked and are allowed to reuse. Re-running with the same --source refreshes the entries."""
import argparse
import asyncio
import csv
import sys
from pathlib import Path

import app.models  # noqa: F401
from app.core.config import get_settings
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.models.enums import EntityType
from app.services.feeds import FeedItem, upsert_listings
from app.services.normalize import normalize


def read_items(path: Path, reference: str | None) -> tuple[list[FeedItem], list[str]]:
    items, problems = [], []
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or not {"type", "value"} <= {h.strip().lower() for h in reader.fieldnames}:
            raise SystemExit("The CSV needs a header row with at least: type,value")
        for line, row in enumerate(reader, start=2):
            row = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
            try:
                etype = EntityType(row["type"].lower())
            except ValueError:
                problems.append(f"line {line}: type must be phone, upi or url (got {row['type']!r})")
                continue
            if normalize(etype, row["value"]) is None:
                problems.append(f"line {line}: {row['value']!r} is not a valid {etype.value}")
                continue
            items.append(FeedItem(etype, row["value"], (row.get("threat") or "fraud")[:40],
                                  (row.get("reference") or reference or None)))
    return items, problems


async def run(a) -> int:
    items, problems = read_items(a.csv, a.reference)
    for p in problems:
        print("skipped", p, file=sys.stderr)
    print(f"{len(items)} valid entries, {len(problems)} skipped")
    if a.dry_run or not items:
        return 0 if items else 1
    if get_settings().auto_create_tables:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    async with SessionLocal() as db:
        stats = await upsert_listings(db, items, source=a.source, kind="trusted", ttl_days=a.days)
    await engine.dispose()
    print(f"{a.source}: {stats['added']} new, {stats['refreshed']} refreshed")
    return 0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("csv", type=Path)
    ap.add_argument("--source", required=True, help='shown to users, e.g. "Kerala Police advisory, Nov 2026"')
    ap.add_argument("--reference", help="link to the original list")
    ap.add_argument("--days", type=int, help="stop counting after this many days (default: never)")
    ap.add_argument("--dry-run", action="store_true", help="only check the file")
    a = ap.parse_args()
    if not 3 <= len(a.source.strip()) <= 80:
        ap.error("--source must be 3-80 characters")
    sys.exit(asyncio.run(run(a)))


if __name__ == "__main__":
    main()
