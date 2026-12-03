"""Warning signs in links: real sites must never be flagged, scam patterns must be, online checks are safe."""
import asyncio

import httpx
import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.models.enums import EntityType
from app.services.feeds import FeedItem, upsert_listings
from app.services.link_intel import LinkIntel
from app.services.link_risk import analyze, registrable_domain
from tests.conftest import register_and_login

# Everyday sites people in India use, including login pages and brand-like names. None may reach "Be careful" (0.4).
REAL_SITES = """sbi.co.in onlinesbi.sbi/personal hdfcbank.com/personal/login netbanking.hdfcbank.com icicibank.com axisbank.com
paytm.com/login phonepe.com amazon.in/gp/your-account flipkart.com/account irctc.co.in/nget/train-search
incometax.gov.in/iec/foportal uidai.gov.in myaadhaar.uidai.gov.in parivahan.gov.in/rcdlstatus indiapost.gov.in
bluedart.com/tracking jio.com/selfcare airtel.in netflix.com/login whatsapp.com wa.me/919876543210 youtube.com/watch
google.com/search github.com/login zomato.com swiggy.com makemytrip.com ndtv.com timesofindia.indiatimes.com/india
bookmyshow.com cred.club razorpay.com/payment-links groww.in zerodha.com/kite licindia.in epfindia.gov.in
npci.org.in/what-we-do/upi/product-overview rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx gov.in mygov.in digilocker.gov.in
bit.ly/3xyz forms.gle/abc docs.google.com/forms/d/e/x/viewform linkedin.com/in/someone instagram.com/p/x
medium.com/@user/post sites.google.com/view/mycollege bigbasket.com tatacliq.com naukri.com/mnjuser/profile unacademy.com
byjus.com wikipedia.org/wiki/Login paypal.com/signin login.microsoftonline.com outlook.live.com apple.com/in icloud.com
facebook.com/login roblox.com/users/1/profile steamcommunity.com/id/x store.steampowered.com coinbase.com binance.com/en
dhl.com/in-en usps.com t.me/channel telegram.org applebees.com pineapple.com outlookindia.com steamboat.com amazonia.org
sbicaps.com sbimf.com sbilife.co.in hdfcsec.com iciciprulife.com axisdirect.in kotakmf.com paytmmoney.com jiosaavn.com
airtelxstream.in netflixtechblog.com amazonaws.com dhlparcel.nl https://www.sbi.co.in/web/personal-banking""".split()

SCAM_LINKS = ["sbi-kyc-update.top/login", "amazon-refund.xyz", "hdfc.bank-verify.in/login", "paytrn.com",
              "phonpe.com/upi", "steamcommunite.com/profile", "sbi.co.in@evil.top/login", "103.21.44.9/upi",
              "sbi-kyc.pages.dev", "xn--pypal-4ve.com", "icici-netbanking-secure.xyz/verify"]


@pytest.mark.parametrize("url", REAL_SITES)
def test_real_sites_are_never_flagged(url):
    a = analyze(url)
    assert a.score < 0.4, [s.code for s in a.signs]


@pytest.mark.parametrize("url", SCAM_LINKS)
def test_scam_link_patterns_are_flagged(url):
    assert analyze(url).score >= 0.4


def test_registrable_domain():
    assert registrable_domain("netbanking.hdfcbank.com") == "hdfcbank.com"
    assert registrable_domain("www.sbi.co.in") == "sbi.co.in"
    assert registrable_domain("evil.bank.in") == "evil.bank.in"


@given(st.text(max_size=200))
def test_random_text_never_crashes(text):
    a = analyze(text)
    assert 0 <= a.score <= 1 and all(s.label for s in a.signs)


# --- Online checks, with the network faked ---------------------------------------------------
class FakeNet(LinkIntel):
    def __init__(self, gets: dict[str, httpx.Response] | None = None, post: httpx.Response | Exception | None = None,
                 key: str = ""):
        super().__init__(network=True, google_key=key)
        self.gets, self.post, self.requested = gets or {}, post, []

    async def _get(self, url, *, follow):
        self.requested.append(url)
        return self.gets.get(url, httpx.Response(404))

    async def _post(self, url, payload, headers=None):
        self.requested.append(url)
        if isinstance(self.post, Exception):
            raise self.post
        self.payload, self.headers = payload, headers
        return self.post


def rdap(date: str) -> httpx.Response:
    return httpx.Response(200, json={"events": [{"eventAction": "registration", "eventDate": date}]})


def test_brand_new_domain_is_a_warning_sign():
    from datetime import UTC, datetime, timedelta
    born = (datetime.now(UTC) - timedelta(days=3)).strftime("%Y-%m-%dT%H:%M:%SZ")
    net = FakeNet({"https://rdap.org/domain/random-shop.com": rdap(born)})
    c = asyncio.run(net.assess("random-shop.com/offer"))
    assert c.domain_age_days == 3 and c.score >= 0.4
    assert any("created 3 days ago" in s.label for s in c.signs)


def test_temporary_registry_errors_are_not_remembered():
    from datetime import UTC, datetime, timedelta
    net = FakeNet({"https://rdap.org/domain/busy.example": httpx.Response(429)})
    assert asyncio.run(net.domain_age_days("busy.example")) is None
    born = (datetime.now(UTC) - timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    net.gets["https://rdap.org/domain/busy.example"] = rdap(born)
    assert asyncio.run(net.domain_age_days("busy.example")) == 2      # asked again, not stuck on the failure
    assert asyncio.run(net.domain_age_days("busy.example")) == 2
    assert net.requested.count("https://rdap.org/domain/busy.example") == 2  # the good answer is cached


def test_official_sites_are_not_looked_up():
    net = FakeNet()
    asyncio.run(net.assess("sbi.co.in/login"))
    assert net.requested == []


def test_short_link_is_followed_only_through_known_shorteners():
    net = FakeNet({"https://bit.ly/abc": httpx.Response(301, headers={"location": "https://sbi-kyc-update.top/login"})})
    c = asyncio.run(net.assess("bit.ly/abc"))
    assert c.expanded_to == "sbi-kyc-update.top/login"
    assert any(s.label.startswith("Leads to a site that uses the name SBI") for s in c.signs)
    # The phishing page itself is never requested; only the shortener and the public registry are
    assert all(u.startswith(("https://bit.ly/", "https://rdap.org/")) for u in net.requested)


def test_ordinary_links_are_never_fetched():
    net = FakeNet()
    asyncio.run(net.expand("evil.example/login"))
    assert net.requested == []


def test_google_safe_browsing_hit_and_attribution():
    hit = httpx.Response(200, json={"matches": [{"threat": {"url": "http://bad.example/x"}}]})
    net = FakeNet(post=hit, key="test-key")
    c = asyncio.run(net.assess("bad.example/x"))
    assert c.safe_browsing is True and c.score >= 0.9 and c.attribution == "Advisory provided by Google"
    assert net.payload["threatInfo"]["threatEntries"] == [{"url": "http://bad.example/x"}, {"url": "http://bad.example/x/"}]


def test_google_match_on_the_trailing_slash_form_still_counts():
    # Google's own test page is listed as ".../testing/malware/"; we store links without the final "/"
    hit = httpx.Response(200, json={"matches": [{"threat": {"url": "http://malware.testing.google.test/testing/malware/"}}]})
    net = FakeNet(post=hit, key="test-key")
    c = asyncio.run(net.assess("malware.testing.google.test/testing/malware"))
    assert c.safe_browsing is True and any(s.code == "safe_browsing" for s in c.signs)


def test_key_goes_in_a_header_not_the_url():
    net = FakeNet(post=httpx.Response(200, json={}), key="secret-key-123")
    c = asyncio.run(net.assess("fine.example"))
    assert c.safe_browsing is False                              # asked, and Google doesn't list it
    assert net.headers == {"X-Goog-Api-Key": "secret-key-123"}
    assert all("secret-key-123" not in u for u in net.requested)


def test_self_test_says_plainly_whether_google_works():
    ok = FakeNet(post=httpx.Response(200, json={"matches": [
        {"threat": {"url": "http://testsafebrowsing.appspot.com/apiv4/ANY_PLATFORM/MALWARE/URL/"}}]}), key="k")
    assert asyncio.run(ok.self_test()) == (True, "working (Google's test page was flagged as expected)")

    invalid = {"error": {"message": "API key not valid. Please pass a valid API key."}}
    bad_key = FakeNet(post=httpx.Response(400, json=invalid), key="k")
    good, detail = asyncio.run(bad_key.self_test())
    assert not good and "API key not valid" in detail and detail.startswith("NOT working")

    blocked = FakeNet(post=httpx.Response(403, json={"error": {"message": "Requests to this API are blocked."}}), key="k")
    assert "is the Safe Browsing API enabled" in asyncio.run(blocked.self_test())[1]

    down = FakeNet(post=httpx.ConnectError("no route"), key="k")
    assert asyncio.run(down.self_test()) == (False, "NOT working: could not reach Google (ConnectError)")

    assert asyncio.run(FakeNet().self_test()) == (False, "off (GOOGLE_SAFE_BROWSING_KEY is not set)")
    clean = FakeNet(post=httpx.Response(200, json={}), key="k")
    assert "didn't flag its own test pages" in asyncio.run(clean.self_test())[1]
    # asks about Google's official v4 test pages, in both slash forms
    asked = [e["url"] for e in clean.payload["threatInfo"]["threatEntries"]]
    assert "http://testsafebrowsing.appspot.com/apiv4/ANY_PLATFORM/MALWARE/URL/" in asked


def test_google_failure_or_no_key_means_no_google_sign():
    net = FakeNet(post=httpx.ConnectError("down"), key="test-key")
    c = asyncio.run(net.assess("fine.example"))
    # a failed call is "not checked", never "Google says it's clean"
    assert c.safe_browsing is None and not any(s.code == "safe_browsing" for s in c.signs)
    nokey = FakeNet()
    assert asyncio.run(nokey.assess("fine.example")).safe_browsing is None
    assert "https://safebrowsing.googleapis.com/v4/threatMatches:find" not in nokey.requested


def test_no_network_setting_never_calls_out():
    off = LinkIntel(network=False, google_key="k")
    c = asyncio.run(off.assess("bit.ly/abc"))
    assert c.expanded_to is None and c.domain_age_days is None and c.safe_browsing is None


# --- In the API -------------------------------------------------------------------------------
def test_check_flags_a_fake_bank_link_in_an_innocent_message(client):
    h = register_and_login(client)
    r = client.post("/v1/check", headers=h, json={"message": "Hi, please see icici-netbanking-secure.xyz/verify"}).json()
    assert r["verdict"] in ("suspicious", "high_risk")
    labels = [s["label"] for s in r["signals"]["link_checks"][0]["signs"]]
    assert any("ICICI" in label for label in labels)


def test_lookup_returns_link_signs(client):
    h = register_and_login(client)
    r = client.get("/v1/entities/lookup", params={"type": "url", "value": "paytrn.com"}, headers=h).json()
    assert r["link_check"]["score"] >= 0.4
    phone = client.get("/v1/entities/lookup", params={"type": "phone", "value": "9876543210"}, headers=h).json()
    assert phone["link_check"] is None


def test_short_link_hiding_a_listed_site_counts_as_listed(client, monkeypatch):
    from app.db.session import SessionLocal

    async def seed():
        async with SessionLocal() as db:
            await upsert_listings(db, [FeedItem(EntityType.url, "plain-looking.example/pay", "phishing")],
                                  source="OpenPhish", kind="feed", ttl_days=7)
    asyncio.run(seed())
    links = client.app.state.risk_engine.links

    async def fake_expand(url):
        return "plain-looking.example/pay"
    monkeypatch.setattr(links, "expand", fake_expand)
    h = register_and_login(client)
    r = client.post("/v1/check", headers=h, json={"url": "bit.ly/hidden"}).json()
    assert r["verdict"] == "high_risk"
    assert any(rep["value"] == "plain-looking.example/pay" and rep["listings"] for rep in r["signals"]["reputation"])


def test_explanation_uses_link_signs_and_picks_the_right_scam_type(client):
    h = register_and_login(client)
    bank = client.post("/v1/check", headers=h, json={"url": "bob-netbanking-secure.xyz/verify"}).json()
    assert bank["verdict"] == "high_risk"
    assert bank["explanation"]["scam_type"] == "kyc_update"
    assert "Uses the name Bank of Baroda but isn’t the official website" in bank["explanation"]["red_flags"]
    shop = client.post("/v1/check", headers=h, json={"url": "amazon-refund.xyz"}).json()
    assert shop["explanation"]["scam_type"] == "impersonation"


@pytest.mark.parametrize("url", ["bob-vila.com", "axis-design.com", "apple-pie-recipes.com", "amazon-river-tours.com",
                                 "bankofbaroda.in/personal-banking", "netbanking.kotak.com", "bankbazaar.com",
                                 "unionbankofindia.co.in", "yesbank.in/personal-banking", "ibanking.bobibanking.com"])
def test_everyday_words_and_real_banks_are_not_flagged(url):
    assert analyze(url).score < 0.4, [s.code for s in analyze(url).signs]


@pytest.mark.parametrize("url", ["apple.com-fmi.app", "paypal.com.secure-check.xyz/login", "amazon-clone-nnzm.vercel.app",
                                 "bob-netbanking-secure.xyz/verify", "boi-kyc-update.in/login", "uco-bank-verify.top",
                                 "yesbank-netbanking.co/login", "secure-onlinebanking-in.com", "idbi-rewards.xyz"])
def test_fake_indian_bank_sites_are_flagged(url):
    assert analyze(url).score >= 0.4
