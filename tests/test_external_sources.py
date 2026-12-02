"""International numbers, public phishing feeds, trusted lists and the retrain quality gate."""
import asyncio
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.db.session import SessionLocal
from app.models.enums import EntityType
from app.services.feeds import FeedItem, parse_openphish, parse_urlhaus, prune_expired, upsert_listings
from app.services.normalize import extract_entities, normalize, normalize_any_phone
from scripts.import_list import read_items
from scripts.retrain import passes_gate
from tests.conftest import register_and_login, signup_body

URLHAUS_SAMPLE = """################################################################
# abuse.ch URLhaus Database Dump (CSV - online URLs only)      #
################################################################
# id,dateadded,url,url_status,last_online,threat,tags,urlhaus_link,reporter
"3301","2026-12-01 10:00:00","http://bad-download.top/payload.apk","online","2026-12-02","malware_download","apk","https://urlhaus.abuse.ch/url/3301/","anon"
"3302","2026-12-01 11:00:00","https://WWW.Evil-Bank-KYC.xyz/login/","online","2026-12-02","phishing","","https://urlhaus.abuse.ch/url/3302/","anon"
"3303","2026-12-01 12:00:00","not a url","online","","phishing","","",""
"""


def run(coro):
    async def go():
        async with SessionLocal() as db:
            return await coro(db)
    return asyncio.run(go())


# --- International numbers --------------------------------------------------------------------
@pytest.mark.parametrize("raw,expected", [
    ("+1 912-642-9003", "+19126429003"), ("+1 (844) 699-2400", "+18446992400"), ("001-844-699-2400", "+18446992400"),
    ("+92 300 1234567", "+923001234567"), ("+91 98765 43210", "+919876543210"), ("98765 43210", "+919876543210"),
    ("0484 2345678", "+914842345678"), ("+91 22 2345 6789", "+912223456789"),
])
def test_international_and_landline_numbers(raw, expected):
    assert normalize(EntityType.phone, raw) == expected


@pytest.mark.parametrize("raw", ["+1 23", "+0 12345678", "12345", "+91 12345", "Rs 50000", "+1234567890123456"])
def test_not_phone_numbers(raw):
    assert normalize_any_phone(raw) is None


@given(st.text(max_size=40))
def test_any_phone_never_crashes_and_is_e164(raw):
    out = normalize_any_phone(raw)
    assert out is None or (out.startswith("+") and out[1:].isdigit() and 8 <= len(out) - 1 <= 15)


def test_international_numbers_found_in_messages_but_not_amounts():
    found = extract_entities("Call +1 844-699-2400 or 98765 43210. Order 123456789012, pay Rs 2,50,000, ref 0012")
    assert found[EntityType.phone] == ["+18446992400", "+919876543210"]


def test_account_phone_stays_indian_only(client):
    r = client.post("/v1/auth/register", json=signup_body(phone="+1 912 642 9003"))
    assert r.status_code == 422 and r.json()["errors"][0]["field"] == "phone"


def test_lookup_and_check_accept_international_numbers(client):
    h = register_and_login(client)
    r = client.get("/v1/entities/lookup", params={"type": "phone", "value": "+1 912-642-9003"}, headers=h)
    assert r.status_code == 200 and r.json()["value"] == "+19126429003"
    assert client.post("/v1/check", json={"phone": "+1 912 642 9003"}, headers=h).status_code == 200
    rep = client.post("/v1/reports", headers=h, json={"entity_type": "phone", "entity_value": "+1 844 699 2400",
                                                      "scam_type": "other", "description": "Called saying I won a refund"})
    assert rep.status_code == 201 and rep.json()["entity"]["value"] == "+18446992400"


# --- Feeds ----------------------------------------------------------------------------------
def test_parsers_read_the_real_formats():
    assert [i.value for i in parse_openphish("https://a.example/x\n\n#comment\nhttp://b.example\n")] == \
        ["https://a.example/x", "http://b.example"]
    items = parse_urlhaus(URLHAUS_SAMPLE)
    assert [(i.value, i.threat) for i in items][:2] == [
        ("http://bad-download.top/payload.apk", "malware download"), ("https://WWW.Evil-Bank-KYC.xyz/login/", "phishing")]
    assert items[0].reference == "https://urlhaus.abuse.ch/url/3301/"


def test_urlhaus_needs_a_key_and_skips_offline_links(monkeypatch):
    from app.services.feeds import FEEDS, MissingKey
    monkeypatch.delenv("URLHAUS_AUTH_KEY", raising=False)
    with pytest.raises(MissingKey):
        FEEDS["urlhaus"].resolved_url()
    monkeypatch.setenv("URLHAUS_AUTH_KEY", "abc123")
    assert FEEDS["urlhaus"].resolved_url() == "https://urlhaus-api.abuse.ch/v2/files/exports/abc123/recent.csv"
    assert FEEDS["openphish"].resolved_url() == "https://openphish.com/feed.txt"
    offline = '"1","2026-12-01","http://dead.example/x","offline","","phishing","","https://urlhaus.abuse.ch/url/1/",""'
    assert parse_urlhaus(offline) == []


def test_import_normalises_refreshes_and_skips_junk(client):
    items = parse_urlhaus(URLHAUS_SAMPLE)
    first = run(lambda db: upsert_listings(db, items, source="URLhaus", kind="feed", ttl_days=7))
    assert (first["added"], first["refreshed"], first["invalid"]) == (2, 0, 1)
    again = run(lambda db: upsert_listings(db, items, source="URLhaus", kind="feed", ttl_days=7))
    assert (again["added"], again["refreshed"]) == (0, 2)


def test_listed_link_gives_a_scam_alert_naming_the_source(client):
    run(lambda db: upsert_listings(db, parse_urlhaus(URLHAUS_SAMPLE), source="URLhaus", kind="feed", ttl_days=7))
    h = register_and_login(client)
    look = client.get("/v1/entities/lookup", params={"type": "url", "value": "evil-bank-kyc.xyz/login"}, headers=h).json()
    assert look["known"] and look["reputation_score"] >= 0.9 and look["verified_reports"] == 0
    assert look["listings"][0]["source"] == "URLhaus" and look["listings"][0]["threat"] == "phishing"
    msg = "Hi, see https://www.evil-bank-kyc.xyz/login for details"
    check = client.post("/v1/check", headers=h, json={"message": msg}).json()
    assert check["verdict"] == "high_risk"  # an innocent-looking message, but the link is listed


def test_expired_listings_stop_counting_and_are_pruned(client):
    past = datetime.now(UTC) - timedelta(days=40)
    run(lambda db: upsert_listings(db, [FeedItem(EntityType.url, "old-phish.top/x", "phishing")],
                                   source="OpenPhish", kind="feed", ttl_days=7, now=past))
    h = register_and_login(client)
    look = client.get("/v1/entities/lookup", params={"type": "url", "value": "old-phish.top/x"}, headers=h).json()
    assert look["listings"] == [] and look["reputation_score"] == 0
    assert run(prune_expired) == 1


def test_trusted_list_counts_even_more(client):
    run(lambda db: upsert_listings(db, [FeedItem(EntityType.phone, "+1 912 642 9003", "fraud", "https://example.gov/advisory")],
                                   source="Example Police advisory", kind="trusted", ttl_days=None))
    h = register_and_login(client)
    look = client.get("/v1/entities/lookup", params={"type": "phone", "value": "+19126429003"}, headers=h).json()
    assert look["reputation_score"] == 0.95 and look["listings"][0]["kind"] == "trusted"


def test_trusted_list_file_reports_bad_rows(tmp_path: Path):
    f = tmp_path / "list.csv"
    rows = ["type,value,threat", "phone,+1 912 642 9003,fraud", "upi,scammer@ybl,", "email,x@y.com,", "phone,123,"]
    f.write_text("\n".join(rows) + "\n", encoding="utf-8")
    items, problems = read_items(f, "https://example.gov/advisory")
    assert [i.value for i in items] == ["+1 912 642 9003", "scammer@ybl"]
    assert items[1].threat == "fraud" and items[0].reference == "https://example.gov/advisory"
    assert len(problems) == 2 and "line 4" in problems[0] and "line 5" in problems[1]


# --- Retrain quality gate --------------------------------------------------------------------
def _report(caught, false_alarms, red=0, auc=0.93, leakage=()):
    return {"scams_caught": {"hits": caught}, "false_alarms": {"hits": false_alarms}, "wrongly_red": {"hits": red},
            "ranking_auc": {"combined": auc}, "leakage": list(leakage)}


def test_retrain_gate_only_accepts_models_that_are_not_worse():
    current = _report(34, 7)
    assert passes_gate(_report(36, 6), current) == []
    assert passes_gate(_report(34, 8), current) == []                          # one extra false alarm is tolerated
    assert "fewer scams" in passes_gate(_report(33, 5), current)[0]
    assert "more false alarms" in passes_gate(_report(36, 9), current)[0]
    assert "Scam alert" in passes_gate(_report(36, 6, red=2), current)[0]
    assert "AUC" in passes_gate(_report(36, 6, auc=0.8), current)[0]
    assert "near-copies" in passes_gate(_report(36, 6, leakage=[{"x": 1}]), current)[0]
