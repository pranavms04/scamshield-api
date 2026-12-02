from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class ExternalListing(TimestampMixin, Base):
    """A number, UPI ID or link that an OUTSIDE source lists as a scam: a public phishing feed (OpenPhish,
    URLhaus) or a trusted list a moderator imported (e.g. a police advisory). Kept separate from user reports so
    the site can always say where a warning came from, and so feed entries can expire (phishing links die fast)."""
    __tablename__ = "external_listings"
    __table_args__ = (UniqueConstraint("entity_id", "source", name="uq_listing_entity_source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    entity_id: Mapped[int] = mapped_column(ForeignKey("entities.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(80))           # "OpenPhish", "URLhaus", "Kerala Police advisory"…
    kind: Mapped[str] = mapped_column(String(20))             # "feed" (automatic) or "trusted" (imported by staff)
    threat: Mapped[str | None] = mapped_column(String(40))    # phishing, malware, fraud…
    reference: Mapped[str | None] = mapped_column(String(500))  # where to read more
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)

    entity: Mapped["Entity"] = relationship(lazy="selectin")  # noqa: F821
