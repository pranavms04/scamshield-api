import math
from datetime import UTC, datetime

from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Entity, ExternalListing, Report
from app.models.enums import EntityType, ReportStatus
from app.schemas.report import EntityReputation, ListingInfo

# How much an outside listing counts. Both are above the 0.7 "Scam alert" line: a trusted list (e.g. a police
# advisory our team imported) or a live entry in a public phishing database is strong evidence on its own.
LISTING_SCORE = {"trusted": 0.95, "feed": 0.9}


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)  # SQLite returns naive datetimes


def reputation_score(verified: int, pending: int) -> float:
    """Saturating curve: 1 verified report ≈ 0.55, 3 ≈ 0.91. Pending reports count a little
    (they're unconfirmed — a rival could file fake reports). Bounded to [0, 1]."""
    evidence = verified + 0.25 * pending
    return round(1 - math.exp(-0.8 * evidence), 3)


async def get_reputation(db: AsyncSession, etype: EntityType, value: str) -> EntityReputation:
    verified = func.count(case((Report.status == ReportStatus.verified, 1)))
    pending = func.count(case((Report.status == ReportStatus.pending, 1)))
    row = (await db.execute(
        select(Entity.id, verified.label("verified"), pending.label("pending"))
        .outerjoin(Report, Report.entity_id == Entity.id)
        .where(Entity.type == etype, Entity.value == value)
        .group_by(Entity.id)
    )).first()
    if row is None:
        return EntityReputation(type=etype, value=value, known=False, verified_reports=0,
                                pending_reports=0, reputation_score=0.0, top_scam_type=None)

    now = datetime.now(UTC)
    rows = (await db.execute(
        select(ExternalListing).where(ExternalListing.entity_id == row.id,
                                      or_(ExternalListing.expires_at.is_(None), ExternalListing.expires_at > now))
        .order_by(ExternalListing.last_seen.desc())
    )).scalars().all()
    listings = [ListingInfo(source=x.source, kind=x.kind, threat=x.threat, reference=x.reference,
                            last_seen=_aware(x.last_seen)) for x in rows]
    listing_score = max((LISTING_SCORE.get(x.kind, 0.0) for x in rows), default=0.0)

    top = (await db.execute(
        select(Report.scam_type).where(Report.entity_id == row.id, Report.status == ReportStatus.verified)
        .group_by(Report.scam_type).order_by(func.count().desc()).limit(1)
    )).scalar_one_or_none()
    return EntityReputation(type=etype, value=value, known=True, verified_reports=row.verified,
                            pending_reports=row.pending, top_scam_type=top, listings=listings,
                            reputation_score=max(reputation_score(row.verified, row.pending), listing_score))
