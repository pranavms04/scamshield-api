"""Staying signed in until sign-out: refresh cookie, rotation, reuse detection, sign-out everywhere."""
import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy import update

from app.db.session import SessionLocal
from app.models import RefreshToken, User
from app.services.sessions import COOKIE
from tests.conftest import DEFAULT_PASSWORD, signup_body

EMAIL = "user@example.com"


def login(client, remember: bool | None = None, password=DEFAULT_PASSWORD):
    data = {"username": EMAIL, "password": password}
    if remember is not None:
        data["remember"] = "true" if remember else "false"
    return client.post("/v1/auth/login", data=data)


def set_cookie_header(r) -> str:
    return next((v for k, v in r.headers.multi_items() if k == "set-cookie" and v.startswith(COOKIE)), "")


def refresh(client, cookie: str | None = None):
    if cookie is not None:  # replace, don't add: two cookies with the same name would both be sent
        client.cookies.clear()
        client.cookies.set(COOKIE, cookie, path="/v1/auth")
    return client.post("/v1/auth/refresh")


def bearer(r) -> dict:
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def db_run(stmt):
    async def go():
        async with SessionLocal() as db:
            await db.execute(stmt)
            await db.commit()
    asyncio.run(go())


def test_login_sets_a_secure_long_lived_cookie(client):
    client.post("/v1/auth/register", json=signup_body())
    r = login(client)
    header = set_cookie_header(r).lower()
    assert r.status_code == 200 and header
    assert "httponly" in header and "samesite=strict" in header and "path=/v1/auth" in header
    assert "max-age=2592000" in header  # 30 days


def test_unticking_keep_me_signed_in_gives_a_browser_session_cookie(client):
    client.post("/v1/auth/register", json=signup_body())
    header = set_cookie_header(login(client, remember=False)).lower()
    assert header and "max-age" not in header and "expires" not in header


def test_refresh_keeps_you_signed_in_and_rotates_the_cookie(client):
    client.post("/v1/auth/register", json=signup_body())
    login(client)
    first = client.cookies.get(COOKIE)
    r = refresh(client)
    assert r.status_code == 200
    assert client.get("/v1/auth/me", headers=bearer(r)).json()["email"] == EMAIL
    assert client.cookies.get(COOKIE) not in (None, first)  # a new cookie every time
    assert refresh(client).status_code == 200                # and the new one works


def test_two_tabs_refreshing_at_once_both_stay_signed_in(client):
    client.post("/v1/auth/register", json=signup_body())
    login(client)
    shared = client.cookies.get(COOKIE)
    assert refresh(client, shared).status_code == 200
    assert refresh(client, shared).status_code == 200  # same old cookie, within the grace window


def test_a_copied_token_used_later_signs_that_session_out(client):
    client.post("/v1/auth/register", json=signup_body())
    login(client)
    stolen = client.cookies.get(COOKIE)
    assert refresh(client).status_code == 200
    current = client.cookies.get(COOKIE)
    # pretend the rotation happened a minute ago, then the thief uses the old token
    db_run(update(RefreshToken).where(RefreshToken.replaced_at.is_not(None))
           .values(replaced_at=datetime.now(UTC) - timedelta(minutes=1)))
    assert refresh(client, stolen).status_code == 401
    assert refresh(client, current).status_code == 401  # the real device has to sign in again too


def test_sign_out_ends_the_session(client):
    client.post("/v1/auth/register", json=signup_body())
    login(client)
    cookie = client.cookies.get(COOKIE)
    r = client.post("/v1/auth/logout")
    assert r.status_code == 204 and COOKIE in r.headers.get("set-cookie", "")
    assert refresh(client, cookie).status_code == 401
    assert client.post("/v1/auth/logout").status_code == 204  # signing out twice is fine


def test_no_cookie_or_garbage_cookie_is_just_signed_out(client):
    assert client.post("/v1/auth/refresh").status_code == 401
    assert refresh(client, "x" * 500).status_code == 401
    assert refresh(client, "not-a-real-token").status_code == 401


def test_expired_or_disabled_accounts_cannot_refresh(client):
    client.post("/v1/auth/register", json=signup_body())
    login(client)
    cookie = client.cookies.get(COOKIE)
    db_run(update(RefreshToken).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
    assert refresh(client, cookie).status_code == 401
    login(client)
    db_run(update(User).values(is_active=False))
    assert refresh(client).status_code == 401


def test_password_change_keeps_this_device_and_signs_out_others(client):
    client.post("/v1/auth/register", json=signup_body())
    laptop = login(client)
    laptop_cookie = client.cookies.get(COOKIE)
    client.cookies.clear()
    phone = login(client)
    r = client.post("/v1/auth/change-password", headers=bearer(phone), json={
        "current_password": DEFAULT_PASSWORD, "new_password": "N3w!Secure#8", "confirm_new_password": "N3w!Secure#8"})
    assert r.status_code == 200
    assert refresh(client).status_code == 200                     # this device (new cookie) stays signed in
    assert refresh(client, laptop_cookie).status_code == 401      # the other one is signed out
    assert client.get("/v1/auth/me", headers=bearer(laptop)).status_code == 401


def test_sign_out_everywhere_keeps_the_device_choice(client):
    client.post("/v1/auth/register", json=signup_body())
    r = login(client, remember=False)
    out = client.post("/v1/auth/logout-all", headers=bearer(r))
    assert out.status_code == 200
    header = set_cookie_header(out).lower()
    assert header and "max-age" not in header  # still a browser-session cookie, as chosen at sign-in


def test_password_reset_signs_out_every_device(client):
    client.post("/v1/auth/register", json=signup_body())
    login(client)
    cookie = client.cookies.get(COOKIE)
    client.post("/v1/auth/forgot-password", json={"email": EMAIL})
    import re
    token = re.search(r"token=([A-Za-z0-9_\-]+)", client.app.state.mailer.outbox[-1].text).group(1)
    assert client.post("/v1/auth/reset-password", json={
        "token": token, "new_password": "N3w!Secure#8", "confirm_new_password": "N3w!Secure#8"}).status_code == 200
    assert refresh(client, cookie).status_code == 401


def test_deleting_the_account_removes_the_cookie(client):
    client.post("/v1/auth/register", json=signup_body())
    r = login(client)
    cookie = client.cookies.get(COOKIE)
    out = client.post("/v1/auth/delete-account", headers=bearer(r), json={"password": DEFAULT_PASSWORD, "confirm": "DELETE"})
    assert out.status_code == 204 and COOKIE in out.headers.get("set-cookie", "")
    assert refresh(client, cookie).status_code == 401
