from sqlalchemy import Enum, ForeignKey, SmallInteger, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin
from app.models.enums import FeedbackCategory, Verdict


class Feedback(TimestampMixin, Base):
    """Remarks about the website. Never stores the message a user checked, only which verdict they rated."""

    __tablename__ = "feedback"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    category: Mapped[FeedbackCategory] = mapped_column(Enum(FeedbackCategory, native_enum=False, length=10), index=True)
    rating: Mapped[int | None] = mapped_column(SmallInteger)       # 1-5
    helpful: Mapped[bool | None] = mapped_column()                 # for category=result
    verdict: Mapped[Verdict | None] = mapped_column(Enum(Verdict, native_enum=False, length=12))
    message: Mapped[str | None] = mapped_column(Text)
    page: Mapped[str | None] = mapped_column(String(200))
    contact_email: Mapped[str | None] = mapped_column(String(254))
