from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class RefreshToken(TimestampMixin, Base):
    """Keeps a device signed in ("Keep me signed in"). The token lives in an HttpOnly cookie that page scripts can't
    read; only its SHA-256 is stored. Every use replaces it with a new one (rotation). All tokens from one sign-in
    share a family_id: if an already-used token shows up again later, someone copied it, so the whole family is
    revoked and that device has to sign in again."""
    __tablename__ = "refresh_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    family_id: Mapped[str] = mapped_column(String(32), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    persistent: Mapped[bool] = mapped_column(default=True)   # False: cookie ends when the browser closes
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    replaced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    user_agent: Mapped[str | None] = mapped_column(String(200))
