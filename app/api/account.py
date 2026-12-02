"""Account recovery and control over your own data: forgot/reset password, sign out everywhere,
download your data and delete your account (rights to access and erasure under India's DPDP Act, 2023)."""
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth import _validation_error, issue_token, personal_info_in_password
from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.security import generate_reset_token, hash_api_key, hash_password, verify_password
from app.db.session import get_db
from app.models import ApiKey, CheckLog, Feedback, PasswordResetToken, RefreshToken, Report, User
from app.models.enums import ReportStatus
from app.schemas.account import DeleteAccount, ForgotPassword, Message, ResetPassword, SiteInfo
from app.schemas.auth import Token
from app.services import sessions
from app.services.mailer import password_changed_email, reset_email

router = APIRouter(prefix="/v1", tags=["account"])

FORGOT_REPLY = ("If an account exists for that email, we've sent a link to reset the password. "
                "Check your inbox and spam folder.")
BAD_LINK = "This reset link is invalid, already used or expired. Please ask for a new one."


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)  # SQLite returns naive datetimes


@router.get("/site", response_model=SiteInfo, tags=["site"])
async def site_info():
    """Public settings the website needs: who to contact, and whether email password reset is available."""
    s = get_settings()
    return SiteInfo(contact_email=s.contact_email or None, grievance_officer=s.grievance_officer or None,
                    password_reset_by_email=s.email_enabled, reset_link_minutes=s.reset_token_minutes)


@router.post("/auth/forgot-password", response_model=Message, status_code=status.HTTP_202_ACCEPTED)
async def forgot_password(payload: ForgotPassword, request: Request, background: BackgroundTasks,
                          db: AsyncSession = Depends(get_db)):
    """Email a one-time reset link. Always gives the same answer, so nobody can use it to find out who has an account."""
    ip = request.client.host if request.client else "unknown"
    request.app.state.reset_ip_limiter.hit(f"ip:{ip}")
    # Max 3 emails per address per hour (counted whether or not the account exists, so it reveals nothing)
    guard = request.app.state.reset_email_guard
    guard.check(f"email:{payload.email}")
    guard.fail(f"email:{payload.email}")

    user = (await db.execute(select(User).where(User.email == payload.email))).scalar_one_or_none()
    if user is not None and user.is_active:
        s = get_settings()
        now = datetime.now(UTC)
        # Only the newest link works
        await db.execute(update(PasswordResetToken)
                         .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
                         .values(used_at=now))
        raw, token_hash = generate_reset_token()
        db.add(PasswordResetToken(user_id=user.id, token_hash=token_hash,
                                  expires_at=now + timedelta(minutes=s.reset_token_minutes)))
        await db.commit()
        link = f"{s.public_url.rstrip('/')}/reset-password?token={raw}"
        background.add_task(request.app.state.mailer.send, reset_email(user.email, user.full_name, link, s.reset_token_minutes))
    return Message(detail=FORGOT_REPLY)


@router.post("/auth/reset-password", response_model=Message)
async def reset_password(payload: ResetPassword, request: Request, background: BackgroundTasks,
                         db: AsyncSession = Depends(get_db)):
    """Set a new password with the link from the email. Signs the account out on every device."""
    request.app.state.reset_ip_limiter.hit(f"ip:{request.client.host if request.client else 'unknown'}")
    row = (await db.execute(select(PasswordResetToken)
                            .where(PasswordResetToken.token_hash == hash_api_key(payload.token)))).scalar_one_or_none()
    now = datetime.now(UTC)
    if row is None or row.used_at is not None or _aware(row.expires_at) <= now:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, BAD_LINK)
    user = await db.get(User, row.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, BAD_LINK)
    if problem := personal_info_in_password(payload.new_password, user):
        raise _validation_error("new_password", problem)

    user.password_hash = hash_password(payload.new_password)
    user.token_version += 1
    row.used_at = now
    await db.commit()
    await sessions.end_all(db, user.id)  # every device signs in again with the new password
    # A forgotten password often follows lockouts; let them sign in straight away
    request.app.state.login_guard.reset(f"acct:email:{user.email}", f"acct:phone:{user.phone}")
    s = get_settings()
    background.add_task(request.app.state.mailer.send, password_changed_email(user.email, user.full_name, s.contact_email))
    return Message(detail="Your password has been changed. Please sign in with your new password.")


@router.post("/auth/refresh", response_model=Token)
async def refresh(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    """Swap the HttpOnly refresh cookie for a new access token (and a new cookie). The website calls this on load,
    when the access token is about to expire, and after a 401; it's how people stay signed in until they sign out."""
    user = await sessions.rotate(db, request, response)
    return issue_token(user)


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    """Sign this device out: revokes its refresh token and removes the cookie. Works even if the access token expired."""
    await sessions.end(db, request, response)


@router.post("/auth/logout-all", response_model=Token)
async def logout_everywhere(request: Request, response: Response, user: User = Depends(get_current_user),
                            db: AsyncSession = Depends(get_db)):
    """Sign out on every other device (for a lost phone or shared computer). Returns a fresh token for this device."""
    user.token_version += 1
    await db.commit()
    await sessions.restart_everywhere(db, request, response, user)
    return issue_token(user)


@router.get("/auth/me/export")
async def export_my_data(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Everything we hold about you, as a JSON file."""
    reports = (await db.execute(select(Report).where(Report.reporter_id == user.id).order_by(Report.id))).scalars().all()
    feedback = (await db.execute(select(Feedback).where(Feedback.user_id == user.id).order_by(Feedback.id))).scalars().all()
    checks = (await db.execute(select(CheckLog).where(CheckLog.user_id == user.id).order_by(CheckLog.id))).scalars().all()
    keys = (await db.execute(select(ApiKey).where(ApiKey.owner_id == user.id).order_by(ApiKey.id))).scalars().all()
    iso = lambda d: _aware(d).isoformat() if d else None  # noqa: E731
    data = {
        "exported_at": datetime.now(UTC).isoformat(),
        "profile": {"id": user.id, "full_name": user.full_name, "email": user.email, "phone": user.phone,
                    "state": user.state.value if user.state else None, "city": user.city, "role": user.role.value,
                    "created_at": iso(user.created_at), "terms_accepted_at": iso(user.terms_accepted_at)},
        "reports": [{"id": r.id, "type": r.entity.type.value, "value": r.entity.value, "scam_type": r.scam_type.value,
                     "description": r.description, "message_text": r.message_text, "status": r.status.value,
                     "moderator_note": r.moderator_note, "created_at": iso(r.created_at), "reviewed_at": iso(r.reviewed_at)}
                    for r in reports],
        "feedback": [{"category": f.category.value, "rating": f.rating, "helpful": f.helpful, "message": f.message,
                      "page": f.page, "created_at": iso(f.created_at)} for f in feedback],
        # We never store the text you check, only a one-way fingerprint and the result
        "checks": [{"verdict": c.verdict.value, "risk_score": c.risk_score, "created_at": iso(c.created_at)} for c in checks],
        "api_keys": [{"name": k.name, "prefix": k.prefix, "active": k.is_active, "created_at": iso(k.created_at)} for k in keys],
    }
    return JSONResponse(data, headers={"Content-Disposition": 'attachment; filename="scamshield-my-data.json"'})


@router.post("/auth/delete-account", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(payload: DeleteAccount, response: Response, user: User = Depends(get_current_user),
                         db: AsyncSession = Depends(get_db)):
    """Permanently delete your account and personal details.

    Reports that our team already CONFIRMED as scams are kept without your name, because they protect other people
    (the privacy policy says so). Everything else you sent is deleted."""
    if not verify_password(payload.password, user.password_hash):
        raise _validation_error("password", "Password is incorrect")
    uid = user.id
    # Explicit statements (not just ON DELETE rules) so this behaves the same on SQLite and PostgreSQL
    await db.execute(delete(Report).where(Report.reporter_id == uid, Report.status != ReportStatus.verified))
    await db.execute(update(Report).where(Report.reporter_id == uid).values(reporter_id=None))
    await db.execute(update(Report).where(Report.moderator_id == uid).values(moderator_id=None))
    await db.execute(delete(Feedback).where(Feedback.user_id == uid))
    await db.execute(update(CheckLog).where(CheckLog.user_id == uid).values(user_id=None))
    await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == uid))
    await db.execute(delete(RefreshToken).where(RefreshToken.user_id == uid))
    await db.execute(delete(ApiKey).where(ApiKey.owner_id == uid))
    await db.execute(delete(User).where(User.id == uid))
    await db.commit()
    sessions.clear_cookie(response)
