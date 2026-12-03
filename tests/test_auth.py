from tests.conftest import register_and_login, signup_body


def test_register_login_me(client):
    headers = register_and_login(client)
    r = client.get("/v1/auth/me", headers=headers)
    assert r.status_code == 200 and r.json()["role"] == "citizen"


def test_duplicate_email_conflict(client):
    body = signup_body("a@example.com")
    assert client.post("/v1/auth/register", json=body).status_code == 201
    assert client.post("/v1/auth/register", json=body).status_code == 409
    # same phone, different email is also a conflict
    r = client.post("/v1/auth/register", json={**body, "email": "b@example.com"})
    assert r.status_code == 409 and "Phone" in r.json()["detail"]


def test_wrong_password(client):
    register_and_login(client)
    r = client.post("/v1/auth/login", data={"username": "user@example.com", "password": "Wr0ng!Pass#1"})
    assert r.status_code == 401


def test_api_key_lifecycle(client):
    headers = register_and_login(client)
    created = client.post("/v1/api-keys", json={"name": "wallet app"}, headers=headers).json()
    assert created["api_key"].startswith("ss_live_")
    listed = client.get("/v1/api-keys", headers=headers).json()
    assert "api_key" not in listed[0]  # the raw key is never shown again
    key_headers = {"X-API-Key": created["api_key"]}
    assert client.post("/v1/check", json={"message": "hello"}, headers=key_headers).status_code == 200
    assert client.delete(f"/v1/api-keys/{created['id']}", headers=headers).status_code == 204
    assert client.post("/v1/check", json={"message": "hello"}, headers=key_headers).status_code == 401


def test_guests_can_check_and_look_up_without_an_account(client):
    r = client.post("/v1/check", json={"message": "Your KYC expired, update at bit.ly/x today"})
    assert r.status_code == 200 and r.json()["verdict"] in ("suspicious", "high_risk")
    look = client.get("/v1/entities/lookup", params={"type": "phone", "value": "98765 43210"})
    assert look.status_code == 200 and look.json()["known"] is False


def test_guests_have_a_stricter_limit(client):
    client.app.state.guest_limiter.per_minute = 3
    codes = [client.post("/v1/check", json={"message": f"hello there {i}"}).status_code for i in range(4)]
    assert codes == [200, 200, 200, 429]
    client.app.state.guest_limiter.per_minute = 10


def test_a_bad_token_is_still_refused_not_treated_as_a_guest(client):
    r = client.post("/v1/check", json={"message": "hi"}, headers={"Authorization": "Bearer not-a-real-token"})
    assert r.status_code == 401


def test_reporting_still_needs_an_account(client):
    r = client.post("/v1/reports", json={"entity_type": "phone", "entity_value": "9876543210",
                                         "scam_type": "other", "description": "They asked for my OTP on a call"})
    assert r.status_code == 401
    assert client.get("/v1/reports/mine").status_code == 401
