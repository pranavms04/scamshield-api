"""Fuzz every API endpoint with random input. The rule: whatever is sent, the server answers with a
clean status (2xx/4xx) and never a 5xx crash. Valid random input must also succeed end to end."""
import asyncio
import os
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from sqlalchemy import update

from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.main import app
from app.models import User
from app.models.enums import Role
from tests.conftest import DEFAULT_PASSWORD, signup_body

# FUZZ_EXAMPLES=2000 pytest tests/test_api_fuzz.py  for a deeper search
FUZZ = settings(max_examples=int(os.getenv("FUZZ_EXAMPLES", "150")), deadline=None,
                suppress_health_check=[HealthCheck.function_scoped_fixture])

json_values = st.recursive(
    st.none() | st.booleans() | st.integers(-10**12, 10**12) | st.floats(allow_nan=False, allow_infinity=False)
    | st.text(max_size=80),
    lambda c: st.lists(c, max_size=3) | st.dictionaries(st.text(max_size=12), c, max_size=3),
    max_leaves=10,
)


def bodies(keys):
    """Dicts that mostly use the endpoint's real field names (so validation goes deep) plus junk keys."""
    return st.one_of(
        st.dictionaries(st.sampled_from(keys), json_values, max_size=len(keys)),
        st.dictionaries(st.sampled_from(keys) | st.text(max_size=12), json_values, max_size=len(keys) + 2),
        json_values,  # not even an object
    )


nasty_text = st.text(max_size=300) | st.sampled_from([
    "", " ", "\x00", "[", "http://[", "%00", "' OR 1=1 --", "<script>alert(1)</script>", "../../etc/passwd",
    "😀" * 50, "a" * 5000, "‮", "९८७६५४३२१०", "+91 98765 43210", "bit.ly/x", "x@ybl",
])


@pytest.fixture(scope="module")
def api():
    with TestClient(app) as c:
        app.state.limiter.per_minute = 10**6           # fuzzing sends thousands of requests
        app.state.guest_limiter.per_minute = 10**6
        app.state.feedback_limiter.per_minute = 10**6
        app.state.reset_ip_limiter.per_minute = 10**6
        app.state.reset_email_guard.max_failures = 10**6
        app.state.login_guard.max_failures = 10**6
        app.state.login_ip_guard.max_failures = 10**6

        def account(email, role=None):
            assert c.post("/v1/auth/register", json=signup_body(email)).status_code == 201
            if role:
                async def promote():
                    async with SessionLocal() as db:
                        await db.execute(update(User).where(User.email == email).values(role=role))
                        await db.commit()
                asyncio.run(promote())
            t = c.post("/v1/auth/login", data={"username": email, "password": DEFAULT_PASSWORD}).json()["access_token"]
            return {"Authorization": f"Bearer {t}"}

        c.citizen = account("fuzz.citizen@example.com")
        c.mod = account("fuzz.mod@example.com", Role.moderator)
        yield c

    async def reset():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
    asyncio.run(reset())


def ok(r):
    assert r.status_code < 500, f"{r.request.method} {r.request.url} -> {r.status_code}: {r.text[:300]}"
    return r


# --- Random garbage never crashes -----------------------------------------------------------
@FUZZ
@given(bodies(["full_name", "email", "phone", "password", "confirm_password", "state", "city", "accept_terms"]))
def test_fuzz_register(api, body):
    ok(api.post("/v1/auth/register", json=body))


@FUZZ
@given(nasty_text, nasty_text, st.one_of(st.none(), nasty_text))
def test_fuzz_login(api, username, password, grant):
    data = {"username": username, "password": password}
    if grant is not None:
        data["grant_type"] = grant
    ok(api.post("/v1/auth/login", data=data))


@FUZZ
@given(bodies(["message", "phone", "upi_id", "url", "explain"]))
def test_fuzz_check(api, body):
    ok(api.post("/v1/check", json=body, headers=api.citizen))


@FUZZ
@given(nasty_text)
def test_fuzz_check_messages(api, message):
    r = ok(api.post("/v1/check", json={"message": message}, headers=api.citizen))
    if r.status_code == 200:
        body = r.json()
        assert 0 <= body["risk_score"] <= 1


@FUZZ
@given(bodies(["entity_type", "entity_value", "scam_type", "description", "message_text"]))
def test_fuzz_report(api, body):
    ok(api.post("/v1/reports", json=body, headers=api.citizen))


@FUZZ
@given(bodies(["category", "rating", "helpful", "verdict", "message", "page", "contact_email"]))
def test_fuzz_feedback(api, body):
    ok(api.post("/v1/feedback", json=body))
    ok(api.post("/v1/feedback", json=body, headers=api.citizen))


@FUZZ
@given(bodies(["full_name", "phone", "state", "city"]))
def test_fuzz_profile_update(api, body):
    ok(api.patch("/v1/auth/me", json=body, headers=api.citizen))


@FUZZ
@given(bodies(["current_password", "new_password", "confirm_new_password"]))
def test_fuzz_change_password(api, body):
    # current_password is never right here, so the real password can't be changed by the fuzzer
    if isinstance(body, dict) and body.get("current_password") == DEFAULT_PASSWORD:
        body["current_password"] = "wrong"
    ok(api.post("/v1/auth/change-password", json=body, headers=api.citizen))


@FUZZ
@given(bodies(["name"]))
def test_fuzz_api_keys(api, body):
    r = ok(api.post("/v1/api-keys", json=body, headers=api.citizen))
    if r.status_code == 201:  # keep under the 10-key limit
        ok(api.delete(f"/v1/api-keys/{r.json()['id']}", headers=api.citizen))


@FUZZ
@given(st.text(max_size=30), st.text(max_size=30))
def test_fuzz_query_params(api, a, b):
    for path, params in [
        ("/v1/entities/lookup", {"type": a, "value": b}),
        ("/v1/reports/mine", {"skip": a, "limit": b}),
        ("/v1/moderation/reports", {"status": a, "limit": b}),
        ("/v1/analytics/trending", {"days": a, "limit": b}),
        ("/v1/analytics/scam-types", {"days": a}),
        ("/v1/analytics/daily-checks", {"days": a}),
        ("/v1/feedback", {"category": a, "skip": b}),
    ]:
        ok(api.get(path, params=params, headers=api.mod))


@FUZZ
@given(st.text(min_size=1, max_size=40) | st.integers(-10**20, 10**20).map(str), bodies(["status", "note"]))
def test_fuzz_path_params(api, segment, body):
    seg = quote(segment, safe="")  # what a browser would send
    ok(api.post(f"/v1/moderation/reports/{seg}/decision", json=body, headers=api.mod))
    ok(api.delete(f"/v1/api-keys/{seg}", headers=api.citizen))


@FUZZ
@given(nasty_text)
def test_fuzz_auth_headers(api, token):
    token = "".join(ch for ch in token if 32 <= ord(ch) < 127)  # headers are printable ASCII on the wire
    ok(api.get("/v1/auth/me", headers={"Authorization": f"Bearer {token}"}))
    ok(api.post("/v1/check", json={"message": "hi"}, headers={"X-API-Key": token}))


@FUZZ
@given(bodies(["email"]), bodies(["token", "new_password", "confirm_new_password"]))
def test_fuzz_password_reset(api, forgot, reset):
    ok(api.post("/v1/auth/forgot-password", json=forgot))
    ok(api.post("/v1/auth/reset-password", json=reset))


@FUZZ
@given(bodies(["password", "confirm"]))
def test_fuzz_delete_account(api, body):
    # the password is never right here, so the fuzz account survives
    if isinstance(body, dict) and body.get("password") == DEFAULT_PASSWORD:
        body["password"] = "wrong"
    ok(api.post("/v1/auth/delete-account", json=body, headers=api.citizen))
    ok(api.get("/v1/auth/me/export", headers=api.citizen))


@FUZZ
@given(st.text(max_size=2000))
def test_fuzz_feed_parsers(api, text):
    """A broken or hostile feed file must never crash the importer."""
    from app.services.feeds import parse_openphish, parse_urlhaus
    for item in parse_openphish(text) + parse_urlhaus(text):
        assert item.value


@FUZZ
@given(nasty_text)
def test_fuzz_refresh_cookie(api, value):
    value = "".join(ch for ch in value if 33 <= ord(ch) < 127 and ch not in ';,"\\')  # what a cookie can carry
    api.cookies.clear()
    if value:
        api.cookies.set("ss_refresh", value, path="/v1/auth")
    ok(api.post("/v1/auth/refresh"))
    ok(api.post("/v1/auth/logout"))
    api.cookies.clear()


# --- Valid random input always works end to end -------------------------------------------
digits = st.from_regex(r"[6-9][0-9]{9}", fullmatch=True)
scam_types = st.sampled_from(["kyc_update", "fake_job", "lottery_prize", "upi_collect", "loan_app",
                              "impersonation", "investment", "delivery", "other"])


@settings(max_examples=40, deadline=None, suppress_health_check=[HealthCheck.function_scoped_fixture])
@given(digits, scam_types, st.text(alphabet="abcdefghij klmnop", min_size=25, max_size=200).filter(lambda s: s.strip()))
def test_valid_report_then_verify_flags_the_number(api, number, scam_type, description):
    r = ok(api.post("/v1/reports", headers=api.citizen, json={
        "entity_type": "phone", "entity_value": number, "scam_type": scam_type, "description": description}))
    if r.status_code == 409:  # Hypothesis repeated a number that's still pending
        return
    assert r.status_code == 201, r.text
    assert ok(api.post(f"/v1/moderation/reports/{r.json()['id']}/decision", json={"status": "verified"},
                       headers=api.mod)).status_code == 200
    rep = ok(api.get("/v1/entities/lookup", params={"type": "phone", "value": "0" + number}, headers=api.citizen)).json()
    assert rep["known"] and rep["verified_reports"] >= 1
    check = ok(api.post("/v1/check", json={"phone": number}, headers=api.citizen)).json()
    assert check["risk_score"] >= rep["reputation_score"]
