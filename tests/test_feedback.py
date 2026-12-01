import pytest

from tests.conftest import make_moderator, register_and_login


def test_guest_and_user_feedback_and_staff_view(client):
    # guest: general rating with a contact email
    r = client.post("/v1/feedback", json={"rating": 4, "message": "Easy to use", "page": "/", "contact_email": "A@Example.com"})
    assert r.status_code == 201
    assert r.json()["user_id"] is None and r.json()["contact_email"] == "a@example.com"

    # signed-in user: result feedback; contact email is ignored for signed-in users
    h = register_and_login(client)
    r = client.post("/v1/feedback", headers=h, json={"category": "result", "helpful": False, "verdict": "suspicious",
                                                     "contact_email": "x@example.com"})
    assert r.status_code == 201 and r.json()["user_id"] is not None and r.json()["contact_email"] is None

    # citizens can't read feedback; staff can
    assert client.get("/v1/feedback", headers=h).status_code == 403
    mod = make_moderator(client)
    items = client.get("/v1/feedback", headers=mod).json()
    assert len(items) == 2
    assert client.get("/v1/feedback", params={"category": "result"}, headers=mod).json()[0]["helpful"] is False
    summary = client.get("/v1/feedback/summary", headers=mod).json()
    assert summary == {"total": 2, "average_rating": 4.0, "helpful_pct": 0.0}


@pytest.mark.parametrize("body", [
    {},                                                    # nothing to say
    {"rating": 0}, {"rating": 6}, {"rating": "5"}, {"rating": 4.5},
    {"category": "bug", "message": "short"},               # bug needs a description
    {"category": "idea"},
    {"category": "result"},                                # helpful required
    {"category": "result", "helpful": "yes"},
    {"rating": 5, "helpful": True},                        # helpful only for result
    {"rating": 5, "verdict": "high_risk"},
    {"rating": 5, "message": "x" * 1001},
    {"rating": 5, "message": "bad\x00byte"},
    {"rating": 5, "page": "https://evil.example"},          # page must be a site path
    {"rating": 5, "contact_email": "not-an-email"},
    {"rating": 5, "category": "praise"},
    {"rating": 5, "extra": 1},
])
def test_feedback_validation(client, body):
    assert client.post("/v1/feedback", json=body).status_code == 422


def test_feedback_rate_limited(client):
    codes = [client.post("/v1/feedback", json={"rating": 5}).status_code for _ in range(6)]
    assert codes == [201] * 5 + [429]


def test_bad_token_still_allows_guest_feedback(client):
    r = client.post("/v1/feedback", json={"rating": 3}, headers={"Authorization": "Bearer garbage"})
    assert r.status_code == 201 and r.json()["user_id"] is None
