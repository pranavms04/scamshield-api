"""Long-lived sign-in ("Keep me signed in") with rotating refresh tokens in an HttpOnly cookie.

Access tokens stay short-lived (ACCESS_TOKEN_MINUTES) and are what the API checks. The website quietly swaps the
refresh cookie for a new access token when one expires, on page load, and when the tab comes back into view, so
people stay signed in until they press Sign out (or don't visit for REFRESH_TOKEN_DAYS).

Security choices:
  * HttpOnly: page scripts can't read the cookie, so injected JavaScript can't steal it.
  * SameSite=Strict and Path=/v1/auth: other websites can't make the browser send it, and it only goes to the
    sign-in endpoints, not every API call.
  * Secure in production: only sent over HTTPS.
  * Rotation with reuse detection: each refresh token works once. A token reused after the short grace window means
    it was copied, so its whole family (that sign-in) is revoked.
  * Grace window: two tabs refreshing at the same moment both present the same token; the second one within
    GRACE_SECONDS still succeeds instead of being mistaken for theft.
"""
import logging
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import hash_api_key
from app.models import RefreshToken, User

log = logging.getLogger(__name__)

COOKIE = "ss_refresh"
COOKIE_PATH = "/v1/auth"
GRACE_SECONDS = 30
SIGNED_OUT = HTTPException(status.HTTP_401_UNAUTHORIZED, "You're signed out. Please sign in again.")


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)  # SQLite returns naive datetimes


def _new_row(user_id: int, family_id: str, persistent: bool, user_agent: str | None, now: datetime) -> tuple[str, RefreshToken]:
    raw = secrets.token_urlsafe(32)
    row = RefreshToken(user_id=user_id, family_id=family_id, token_hash=hash_api_key(raw), persistent=persistent,
                       expires_at=now + timedelta(days=get_settings().refresh_token_days),
                       user_agent=(user_agent or "")[:200] or None)
    return raw, row


def set_cookie(response: Response, raw: str, persistent: bool) -> None:
    s = get_settings()
    response.set_cookie(COOKIE, raw, httponly=True, samesite="strict", path=COOKIE_PATH,
                        secure=s.environment == "prod",
                        max_age=s.refresh_token_days * 86400 if persistent else None)  # None: ends with the browser


def clear_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE, path=COOKIE_PATH, httponly=True, samesite="strict",
                           secure=get_settings().environment == "prod")


async def start(db: AsyncSession, response: Response, user: User, *, persistent: bool, request: Request) -> None:
    """Begin a new signed-in device session (a new token family)."""
    now = datetime.now(UTC)
    raw, row = _new_row(user.id, secrets.token_hex(16), persistent, request.headers.get("user-agent"), now)
    db.add(row)
    await db.commit()
    set_cookie(response, raw, persistent)


async def rotate(db: AsyncSession, request: Request, response: Response) -> User:
    """Swap the refresh cookie for a new one and return the user it belongs to."""
    raw = request.cookies.get(COOKIE)
    if not raw or len(raw) > 128:
        raise SIGNED_OUT
    row = (await db.execute(select(RefreshToken).where(RefreshToken.token_hash == hash_api_key(raw)))).scalar_one_or_none()
    now = datetime.now(UTC)
    if row is None:
        clear_cookie(response)
        raise SIGNED_OUT
    if row.revoked_at is not None:
        concurrent = row.replaced_at is not None and now - _aware(row.replaced_at) <= timedelta(seconds=GRACE_SECONDS)
        if not concurrent:
            # A used token came back after the grace window: it was copied. Sign that device session out everywhere.
            await db.execute(update(RefreshToken).where(RefreshToken.family_id == row.family_id,
                                                        RefreshToken.revoked_at.is_(None)).values(revoked_at=now))
            await db.commit()
            log.warning("refresh token reuse detected; session family revoked",
                        extra={"extra_fields": {"user_id": row.user_id}})
            clear_cookie(response)
            raise SIGNED_OUT
    if _aware(row.expires_at) <= now:
        clear_cookie(response)
        raise SIGNED_OUT
    user = await db.get(User, row.user_id)
    if user is None or not user.is_active:
        clear_cookie(response)
        raise SIGNED_OUT

    if row.revoked_at is None:
        row.revoked_at = row.replaced_at = now
    new_raw, new_row = _new_row(user.id, row.family_id, row.persistent, request.headers.get("user-agent"), now)
    db.add(new_row)
    await db.commit()
    set_cookie(response, new_raw, row.persistent)
    return user


async def end(db: AsyncSession, request: Request, response: Response) -> None:
    """Sign this device out: revoke its token family and remove the cookie."""
    raw = request.cookies.get(COOKIE)
    if raw and len(raw) <= 128:
        row = (await db.execute(select(RefreshToken).where(RefreshToken.token_hash == hash_api_key(raw)))).scalar_one_or_none()
        if row is not None:
            await db.execute(update(RefreshToken).where(RefreshToken.family_id == row.family_id,
                                                        RefreshToken.revoked_at.is_(None))
                             .values(revoked_at=datetime.now(UTC)))
            await db.commit()
    clear_cookie(response)


async def end_all(db: AsyncSession, user_id: int) -> None:
    """Sign out every device (password change/reset, "sign out everywhere")."""
    await db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
                     .values(revoked_at=datetime.now(UTC)))
    await db.commit()


async def restart_everywhere(db: AsyncSession, request: Request, response: Response, user: User) -> None:
    """Sign out every OTHER device but keep this one signed in, with the same "Keep me signed in" choice it had."""
    persistent = True
    raw = request.cookies.get(COOKIE)
    if raw and len(raw) <= 128:
        row = (await db.execute(select(RefreshToken).where(RefreshToken.token_hash == hash_api_key(raw)))).scalar_one_or_none()
        if row is not None and row.user_id == user.id:
            persistent = row.persistent
    await end_all(db, user.id)
    await start(db, response, user, persistent=persistent, request=request)
