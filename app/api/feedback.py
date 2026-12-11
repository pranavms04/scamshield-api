from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_optional_user, require_role
from app.core.net import client_ip
from app.db.session import get_db
from app.models import Feedback, User
from app.models.enums import FeedbackCategory, Role
from app.schemas.feedback import FeedbackCreate, FeedbackRead, FeedbackSummary

router = APIRouter(prefix="/v1/feedback", tags=["feedback"])


@router.post("", response_model=FeedbackRead, status_code=status.HTTP_201_CREATED)
async def send_feedback(payload: FeedbackCreate, request: Request, user: User | None = Depends(get_optional_user),
                        db: AsyncSession = Depends(get_db)):
    """Send remarks about the website. Works signed in or as a guest (guests are rate-limited by IP)."""
    who = f"user:{user.id}" if user else f"ip:{client_ip(request)}"
    request.app.state.feedback_limiter.hit(who)  # 429 if someone floods the form
    fb = Feedback(
        user_id=user.id if user else None,
        category=payload.category, rating=payload.rating, helpful=payload.helpful, verdict=payload.verdict,
        message=payload.message, page=payload.page,
        contact_email=None if user else (payload.contact_email.lower() if payload.contact_email else None),
    )
    db.add(fb)
    await db.commit()
    await db.refresh(fb)
    return fb


staff = Depends(require_role(Role.moderator, Role.admin))


@router.get("", response_model=list[FeedbackRead])
async def list_feedback(category: FeedbackCategory | None = None,
                        skip: Annotated[int, Query(ge=0, le=10_000)] = 0, limit: Annotated[int, Query(ge=1, le=200)] = 50,
                        _: User = staff, db: AsyncSession = Depends(get_db)):
    q = select(Feedback).order_by(Feedback.id.desc()).offset(skip).limit(limit)
    if category:
        q = q.where(Feedback.category == category)
    return (await db.execute(q)).scalars().all()


@router.get("/summary", response_model=FeedbackSummary)
async def feedback_summary(_: User = staff, db: AsyncSession = Depends(get_db)):
    row = (await db.execute(select(
        func.count(Feedback.id),
        func.avg(Feedback.rating),
        func.avg(cast(Feedback.helpful, Integer)),
    ))).one()
    total, avg_rating, helpful = row
    return FeedbackSummary(total=total, average_rating=round(float(avg_rating), 2) if avg_rating is not None else None,
                           helpful_pct=round(100 * float(helpful), 1) if helpful is not None else None)
