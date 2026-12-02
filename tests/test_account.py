"""Forgot/reset password, sign out everywhere, download my data, delete my account."""
import asyncio
import re
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update

from app.db.session import SessionLocal
from app.models import PasswordResetToken, Report, User
from tests.conftest import DEFAULT_PASSWORD, make_moderator, register_and_login, signup_body

NEW = "N3w!Secure#8"


def outbox(client):
    return client.app.state.mailer.outbox


def reset_link_token(client) -> str:
    return re.search(r"token=([A-Za-z0-9_\-]+)", outbox(client)[-1].text).group(1)


def ask_reset(client, email="user@example.com"):
    return client.post("/v1/auth/forgot-password", json={"email": email})


def do_reset(client, token, password=NEW, confirm=None):
    return client.post("/v1/auth/reset-password",
                       json={"token": token, "new_password": password, "confirm_new_password": confirm or password})


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# --- Forgot password -------------------------------------------------------------------------
def test_same_answer_whether_or_not_the_account_exists(client):
    register_and_login(client)
    outbox(client).clear()
    known, unknown = ask_reset(client, "User@Example.com"), ask_reset(client, "nobody@example.com")
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    assert len(outbox(client)) == 1 and outbox(client)[0].to == "user@example.com"  # only the real account gets mail
    mail = outbox(client)[0]
    assert "/reset-password?token=" in mail.text and "30 minutes" in mail.text and "never ask for your OTP" in mail.text


def test_reset_changes_password_signs_out_everywhere_and_works_once(client):
    old_session = register_and_login(client)
    ask_reset(client)
    token = reset_link_token(client)
    r = do_reset(client, token)
    assert r.status_code == 200, r.json()
    assert client.get("/v1/auth/me", headers=old_session).status_code == 401          # stolen sessions die
    assert client.post("/v1/auth/login", data={"username": "user@example.com", "password": DEFAULT_PASSWORD}).status_code == 401
    assert client.post("/v1/auth/login", data={"username": "user@example.com", "password": NEW}).status_code == 200
    assert do_reset(client, token, "An0ther!Pass#7").status_code == 400                # one use only
    assert "password was changed" in outbox(client)[-1].subject.lower()                # owner is told


def test_only_the_newest_link_works(client):
    register_and_login(client)
    ask_reset(client)
    first = reset_link_token(client)
    ask_reset(client)
    second = reset_link_token(client)
    assert do_reset(client, first).status_code == 400
    assert do_reset(client, second).status_code == 200


def test_expired_and_made_up_links_are_rejected(client):
    register_and_login(client)
    ask_reset(client)
    token = reset_link_token(client)

    async def expire():
        async with SessionLocal() as db:
            await db.execute(update(PasswordResetToken).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
            await db.commit()
    asyncio.run(expire())
    assert do_reset(client, token).status_code == 400
    assert do_reset(client, "x" * 43).status_code == 400
    assert do_reset(client, "bad token!").status_code == 422       # wrong shape: validation error, not a DB lookup


def test_reset_still_enforces_password_rules(client):
    register_and_login(client)
    ask_reset(client)
    token = reset_link_token(client)
    assert do_reset(client, token, "weakpass").status_code == 422
    assert do_reset(client, token, NEW, "N3w!Secure#9").status_code == 422           # don't match
    r = do_reset(client, token, "Priya!Strong9")                                     # contains her name
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "new_password"
    assert do_reset(client, token).status_code == 200                                # link survives a typo


def test_reset_emails_are_limited_per_address(client):
    register_and_login(client)
    for _ in range(3):
        assert ask_reset(client).status_code == 202
    r = ask_reset(client)
    assert r.status_code == 429 and "Retry-After" in r.headers
    assert ask_reset(client, "nobody@example.com").status_code == 202  # other addresses unaffected


def test_reset_unlocks_a_locked_out_account(client):
    register_and_login(client)
    for _ in range(5):
        client.post("/v1/auth/login", data={"username": "user@example.com", "password": "Wr0ng!Pass#1"})
    assert client.post("/v1/auth/login", data={"username": "user@example.com", "password": DEFAULT_PASSWORD}).status_code == 429
    ask_reset(client)
    do_reset(client, reset_link_token(client))
    assert client.post("/v1/auth/login", data={"username": "user@example.com", "password": NEW}).status_code == 200


def test_disabled_accounts_get_no_reset_email(client):
    register_and_login(client)

    async def disable():
        async with SessionLocal() as db:
            await db.execute(update(User).values(is_active=False))
            await db.commit()
    asyncio.run(disable())
    outbox(client).clear()
    assert ask_reset(client).status_code == 202 and outbox(client) == []


# --- Sessions --------------------------------------------------------------------------------
def test_sign_out_everywhere_keeps_this_device(client):
    phone = register_and_login(client)
    laptop = bearer(client.post("/v1/auth/login", data={"username": "user@example.com", "password": DEFAULT_PASSWORD})
                    .json()["access_token"])
    r = client.post("/v1/auth/logout-all", headers=laptop)
    assert r.status_code == 200
    assert client.get("/v1/auth/me", headers=phone).status_code == 401
    assert client.get("/v1/auth/me", headers=laptop).status_code == 401
    assert client.get("/v1/auth/me", headers=bearer(r.json()["access_token"])).status_code == 200


# --- Your data -------------------------------------------------------------------------------
def report(client, h, value="9876500001", desc="Called pretending to be from my bank asking for OTP"):
    r = client.post("/v1/reports", headers=h, json={"entity_type": "phone", "entity_value": value,
                                                    "scam_type": "impersonation", "description": desc})
    assert r.status_code == 201, r.json()
    return r.json()["id"]


def test_export_contains_my_data_and_no_secrets(client):
    h = register_and_login(client)
    report(client, h)
    client.post("/v1/check", json={"message": "Your KYC expired, update now"}, headers=h)
    client.post("/v1/feedback", json={"category": "general", "rating": 5}, headers=h)
    r = client.get("/v1/auth/me/export", headers=h)
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    data = r.json()
    assert data["profile"]["email"] == "user@example.com" and data["profile"]["phone"].startswith("+91")
    assert len(data["reports"]) == 1 and data["reports"][0]["value"] == "+919876500001"
    assert len(data["checks"]) == 1 and len(data["feedback"]) == 1
    assert "password" not in r.text.lower().replace("password_reset", "") and "key_hash" not in r.text
    assert client.get("/v1/auth/me/export").status_code == 401


def delete_account(client, h, body):
    return client.post("/v1/auth/delete-account", headers=h, json=body)


def test_delete_account_keeps_only_confirmed_scam_reports_anonymously(client):
    h = register_and_login(client)
    mod = make_moderator(client)
    confirmed = report(client, h, "9876500001")
    pending = report(client, h, "9876500002")
    client.post(f"/v1/moderation/reports/{confirmed}/decision", json={"status": "verified"}, headers=mod)

    assert delete_account(client, h, {"password": "Wr0ng!Pass#1", "confirm": "DELETE"}).status_code == 422
    assert delete_account(client, h, {"password": DEFAULT_PASSWORD, "confirm": "yes"}).status_code == 422
    assert delete_account(client, h, {"password": DEFAULT_PASSWORD, "confirm": "delete"}).status_code == 204

    async def state():
        async with SessionLocal() as db:
            users = (await db.execute(select(User.email))).scalars().all()
            reps = {r.id: r.reporter_id for r in (await db.execute(select(Report))).scalars().all()}
            return users, reps
    users, reps = asyncio.run(state())
    assert "user@example.com" not in users
    assert reps == {confirmed: None}                 # confirmed scam kept without a name; pending one deleted
    assert pending not in reps
    assert client.get("/v1/auth/me", headers=h).status_code == 401
    # The number still shows as a confirmed scam for everyone else
    look = client.get("/v1/entities/lookup", params={"type": "phone", "value": "9876500001"}, headers=mod).json()
    assert look["verified_reports"] == 1
    # And the email/phone can be used again
    assert client.post("/v1/auth/register", json=signup_body()).status_code == 201


def test_site_info_is_public(client):
    r = client.get("/v1/site")
    assert r.status_code == 200
    assert r.json() == {"contact_email": None, "grievance_officer": None, "password_reset_by_email": True,
                        "reset_link_minutes": 30}
