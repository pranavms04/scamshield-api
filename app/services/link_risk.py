"""Warning signs in a LINK itself, so brand-new phishing links are caught before anyone reports them.

Offline signs (instant, always on): a bank or brand name on a site that isn't theirs, lookalike spellings, disguised
letters (punycode), a bare IP address, "@" tricks, very deep subdomains, cheap/abused domain endings, URL shorteners,
login/KYC wording on an unofficial site.

Online signs (app/services/link_intel.py, cached, optional): how old the domain is (public RDAP registry), where a
short link really leads, and Google Safe Browsing (only with GOOGLE_SAFE_BROWSING_KEY).

Each sign has a weight; they combine as independent evidence: score = 1 - prod(1 - weight). Weights were chosen so a
single weak sign (a short link, a .top domain) stays below the 0.4 "Be careful" line, while impersonating a bank, or
a weak sign plus a brand-new domain, crosses it. tests/test_link_risk.py checks real Indian sites are never flagged.
"""
import ipaddress
import re
import unicodedata
from dataclasses import dataclass, field
from urllib.parse import urlparse

# Official domains of brands scammers copy. A brand word on any OTHER domain is a strong sign of impersonation.
OFFICIAL: dict[str, set[str]] = {
    "sbi": {"sbi.co.in", "onlinesbi.sbi", "sbi.bank.in", "onlinesbi.com", "sbicard.com", "yonosbi.com"},
    "hdfc": {"hdfcbank.com", "hdfc.com", "hdfcbank.bank.in", "hdfclife.com", "hdfcergo.com"},
    "icici": {"icicibank.com", "icici.bank.in", "iciciprulife.com", "icicilombard.com", "icicidirect.com"},
    "axis": {"axisbank.com", "axis.bank.in", "axisbank.co.in"},
    "kotak": {"kotak.com", "kotak.bank.in", "kotaksecurities.com"},
    "pnb": {"pnbindia.in", "pnb.bank.in", "netpnb.com"},
    "bankofbaroda": {"bankofbaroda.in", "bankofbaroda.bank.in", "bobibanking.com"},
    "canara": {"canarabank.com", "canarabank.bank.in"},
    "paytm": {"paytm.com", "paytm.in", "paytmbank.com"},
    "phonepe": {"phonepe.com"},
    "googlepay": {"google.com", "pay.google.com"},
    "gpay": {"google.com"},
    "bhim": {"bhimupi.org.in", "npci.org.in"},
    "npci": {"npci.org.in"},
    "rbi": {"rbi.org.in"},
    "uidai": {"uidai.gov.in"},
    "aadhaar": {"uidai.gov.in", "myaadhaar.uidai.gov.in"},
    "incometax": {"incometax.gov.in", "incometaxindia.gov.in"},
    "epfo": {"epfindia.gov.in", "epfo.gov.in"},
    "irctc": {"irctc.co.in"},
    "indiapost": {"indiapost.gov.in"},
    "parivahan": {"parivahan.gov.in"},
    "echallan": {"parivahan.gov.in"},
    "fastag": {"npci.org.in", "ihmcl.co.in"},
    "bluedart": {"bluedart.com"},
    "dtdc": {"dtdc.in", "dtdc.com"},
    "delhivery": {"delhivery.com"},
    "fedex": {"fedex.com"},
    "amazon": {"amazon.in", "amazon.com", "amazonpay.in"},
    "flipkart": {"flipkart.com"},
    "jio": {"jio.com", "jiomart.com", "jiocinema.com"},
    "airtel": {"airtel.in", "airtel.com"},
    "netflix": {"netflix.com"},
    "whatsapp": {"whatsapp.com", "wa.me"},
    "lic": {"licindia.in"},
    # More Indian banks, including the short names scammers use ("bob-netbanking-secure.xyz")
    "bob": {"bankofbaroda.in", "bankofbaroda.bank.in", "bobibanking.com", "bobcard.co.in"},
    "boi": {"bankofindia.co.in", "boi.bank.in"},
    "bankofindia": {"bankofindia.co.in", "boi.bank.in"},
    "unionbank": {"unionbankofindia.co.in", "union.bank.in"},
    "idbi": {"idbibank.in", "idbi.bank.in"},
    "yesbank": {"yesbank.in", "yes.bank.in"},
    "indusind": {"indusind.com", "indusind.bank.in"},
    "federalbank": {"federalbank.co.in", "federal.bank.in"},
    "uco": {"ucobank.com", "uco.bank.in"},
    "ucobank": {"ucobank.com", "uco.bank.in"},
    "iob": {"iob.in", "iob.bank.in"},
    "centralbank": {"centralbankofindia.co.in"},
    "idfc": {"idfcfirstbank.com", "idfcfirst.bank.in"},
    "rbl": {"rblbank.com", "rbl.bank.in"},
    "aubank": {"aubank.in"},
    # Global brands phished worldwide (people in India use them too)
    "paypal": {"paypal.com"},
    "microsoft": {"microsoft.com", "live.com", "microsoftonline.com", "office.com"},
    "outlook": {"outlook.com", "live.com", "office.com"},
    "office365": {"office.com", "microsoft.com"},
    "apple": {"apple.com"},
    "icloud": {"icloud.com", "apple.com"},
    "facebook": {"facebook.com", "fb.com"},
    "instagram": {"instagram.com"},
    "telegram": {"telegram.org", "t.me"},
    "roblox": {"roblox.com"},
    "steamcommunity": {"steamcommunity.com"},
    "steampowered": {"steampowered.com"},
    "coinbase": {"coinbase.com"},
    "binance": {"binance.com"},
    "metamask": {"metamask.io"},
    "docusign": {"docusign.com", "docusign.net"},
    "dhl": {"dhl.com", "dhl.co.in"},
    "usps": {"usps.com"},
    "gmail": {"google.com", "gmail.com"},
}
# Words that would match normal words inside unrelated domains if searched as plain substrings; matched as whole labels
SHORT_BRANDS = {"sbi", "lic", "pnb", "rbi", "jio", "axis", "dtdc", "bhim", "gpay", "npci", "dhl", "usps", "apple",
                "bob", "boi", "uco", "iob", "idbi", "idfc", "rbl"}
# Brand names that are also everyday words or names ("bob-vila.com", "axis-design.com", "apple-pie-recipes.com",
# "amazon-river-tours.com"). They only count as impersonation when the address also talks about banking or accounts.
AMBIGUOUS_BRANDS = {"bob", "boi", "uco", "iob", "rbl", "axis", "lic", "apple", "amazon", "outlook", "telegram", "steam"}
ACCOUNT_CONTEXT = re.compile(r"(bank|banking|kyc|login|signin|verify|secure|update|upi|pay|refund|reward|card|otp|"
                             r"account|wallet|support|help|care|customer|offer|claim|bonus|prize|loan)", re.I)
# Online banking always lives on the bank's own domain; these words on any other site are a strong sign
BANKING_WORDS = re.compile(r"(net|online|internet|mobile|e|retail|corporate)[-_.]?banking|bankingsecure|secure[-_.]?bank",
                           re.I)

# How brand names are written for people (default: Title case)
DISPLAY = {
    "sbi": "SBI", "hdfc": "HDFC", "icici": "ICICI", "pnb": "PNB", "rbi": "RBI", "lic": "LIC", "npci": "NPCI", "uidai": "UIDAI",
    "irctc": "IRCTC", "epfo": "EPFO", "dhl": "DHL", "usps": "USPS", "bhim": "BHIM", "phonepe": "PhonePe", "paypal": "PayPal",
    "gpay": "GPay", "googlepay": "Google Pay", "fastag": "FASTag", "echallan": "e-Challan", "indiapost": "India Post",
    "bankofbaroda": "Bank of Baroda", "incometax": "Income Tax", "steamcommunity": "Steam", "steampowered": "Steam",
    "office365": "Office 365", "icloud": "iCloud", "metamask": "MetaMask", "docusign": "DocuSign", "whatsapp": "WhatsApp",
    "bluedart": "Blue Dart", "paytm": "Paytm", "aadhaar": "Aadhaar", "parivahan": "Parivahan",
    "bob": "Bank of Baroda", "boi": "Bank of India", "bankofindia": "Bank of India", "unionbank": "Union Bank",
    "idbi": "IDBI", "yesbank": "Yes Bank", "indusind": "IndusInd", "federalbank": "Federal Bank", "uco": "UCO Bank",
    "ucobank": "UCO Bank", "iob": "Indian Overseas Bank", "centralbank": "Central Bank of India", "idfc": "IDFC First",
    "rbl": "RBL Bank", "aubank": "AU Bank", "axis": "Axis Bank", "kotak": "Kotak", "canara": "Canara Bank",
}

SHORTENERS = {
    "bit.ly", "tinyurl.com", "t.co", "cutt.ly", "rb.gy", "is.gd", "ow.ly", "shorturl.at", "tiny.cc", "rebrand.ly",
    "goo.su", "t.ly", "s.id", "v.gd", "bl.ink", "short.io", "shorturl.asia", "urlto.me", "to.lk", "hotm.io", "qr.ae",
}
# Endings cheap enough to be popular with throwaway scam sites (not proof on their own: low weight)
RISKY_TLDS = {"top", "xyz", "click", "link", "live", "shop", "buzz", "rest", "cfd", "sbs", "icu", "cyou", "monster",
              "quest", "lol", "mom", "bond", "vip", "site", "online", "store", "info", "work", "support", "help"}
# Free hosting where anyone can make "sbi-kyc.pages.dev"; the brand check uses the full host there
SHARED_HOSTS = {"pages.dev", "workers.dev", "netlify.app", "vercel.app", "github.io", "web.app", "firebaseapp.com",
                "gitbook.io", "blogspot.com", "wixsite.com", "weebly.com", "glitch.me", "onrender.com", "000webhostapp.com",
                "sites.google.com", "framer.website", "replit.app", "herokuapp.com", "duckdns.org", "ngrok.io", "ngrok-free.app"}
SENSITIVE = re.compile(r"(login|log-in|signin|verify|verification|kyc|update|secure|account|wallet|reward|refund|"
                       r"claim|unlock|reactivate|blocked|suspend|otp|pan|aadhaar|password|bank)", re.I)
TWO_LEVEL_SUFFIXES = {"co.in", "net.in", "org.in", "gov.in", "ac.in", "edu.in", "res.in", "gen.in", "firm.in", "ind.in",
                      "bank.in", "co.uk", "org.uk", "com.au", "com.br", "co.za"}
HOMOGLYPHS = [("rn", "m"), ("vv", "w"), ("0", "o"), ("1", "l"), ("3", "e"), ("5", "s"), ("@", "a")]


@dataclass(frozen=True)
class LinkSign:
    code: str
    label: str      # plain English words; the website builds its own wording from code + params in other languages
    weight: float
    params: dict = field(default_factory=dict)


@dataclass
class LinkAnalysis:
    url: str
    host: str
    domain: str                       # registrable domain, e.g. sbi.co.in
    signs: list[LinkSign] = field(default_factory=list)
    is_shortener: bool = False

    @property
    def score(self) -> float:
        p = 1.0
        for s in self.signs:
            p *= 1 - s.weight
        return round(1 - p, 3)


def registrable_domain(host: str) -> str:
    labels = host.split(".")
    if len(labels) >= 3 and ".".join(labels[-2:]) in TWO_LEVEL_SUFFIXES:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])


def _official_for(host: str, domain: str) -> set[str]:
    return {b for b, doms in OFFICIAL.items() if domain in doms or host in doms or any(host.endswith("." + d) for d in doms)}


def _edit_distance(a: str, b: str, limit: int = 2) -> int:
    """Levenshtein distance, giving up early once it exceeds `limit`."""
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        if min(cur) > limit:
            return limit + 1
        prev = cur
    return prev[-1]


def _deglyph(text: str) -> str:
    for a, b in HOMOGLYPHS:
        text = text.replace(a, b)
    return text


def analyze(url: str) -> LinkAnalysis:
    """Offline warning signs for one link (raw or normalised)."""
    raw = url.strip()
    try:  # an unbalanced "[" makes urlparse think it's a broken IPv6 address (found by the random-text test)
        parsed = urlparse(raw if re.match(r"^[a-z][a-z0-9+.-]*://", raw, re.I) else "http://" + raw)
        host = (parsed.hostname or "").lower().rstrip(".")
    except ValueError:
        return LinkAnalysis(url=raw, host="", domain="")
    netloc = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    domain = registrable_domain(host) if host else ""
    a = LinkAnalysis(url=raw, host=host, domain=domain)
    if not host:
        return a
    path = parsed.path or ""
    add = a.signs.append

    try:
        ipaddress.ip_address(host.strip("[]"))
        add(LinkSign("ip_address", "Uses a bare number address instead of a website name", 0.5))
    except ValueError:
        pass
    if "@" in netloc:
        add(LinkSign("at_trick", "Hides the real website after an “@” (a common trick)", 0.5))
    if "xn--" in host:
        add(LinkSign("punycode", "Uses look-alike letters from other alphabets", 0.4))
    elif any(unicodedata.category(c).startswith("L") and not c.isascii() for c in host):
        add(LinkSign("punycode", "Uses look-alike letters from other alphabets", 0.4))

    a.is_shortener = domain in SHORTENERS or host in SHORTENERS
    if a.is_shortener:
        add(LinkSign("shortener", "A short link that hides where it really goes", 0.25))

    official_brands = _official_for(host, domain)
    # "apple.com-fmi.app", "paypal.com.secure-check.xyz": a real company's address at the START of a different site
    disguise = next((d for doms in OFFICIAL.values() for d in sorted(doms) if domain != d and not host.endswith("." + d)
                     and (host.startswith((d + "-", d + ".")) or f".{d}-" in host or f".{d}." in host)), None)
    if disguise:
        add(LinkSign("disguised_domain", f"Starts with “{disguise}” to look real, but the actual website is “{domain}”", 0.6,
                     {"disguise": disguise, "domain": domain}))
    shared = any(host == h or host.endswith("." + h) for h in SHARED_HOSTS)
    # Whole word ("amazon-refund.top", "sbi.kyc-update.in") is strong evidence. Inside a longer word
    # ("outlookindia.com", a real magazine) it's weak on its own and only counts together with other signs.
    tokens = set(re.split(r"[.\-_0-9]+", host))
    squashed = re.sub(r"[.\-_0-9]", "", host)
    shared = any(host == h or host.endswith("." + h) for h in SHARED_HOSTS)
    # A big brand's name on a free website builder is suspicious in itself ("amazon-clone-x.vercel.app")
    has_context = shared or bool(ACCOUNT_CONTEXT.search(host + path))
    whole = sorted(b for b in OFFICIAL if b not in official_brands and b in tokens
                   and (b not in AMBIGUOUS_BRANDS or has_context))
    embedded = sorted(b for b in OFFICIAL if b not in official_brands and b not in SHORT_BRANDS
                      and (b not in AMBIGUOUS_BRANDS or has_context)
                      and b not in whole and b in squashed)
    impersonated = whole or embedded

    def _names(bs: list[str]) -> str:
        return ", ".join(dict.fromkeys(DISPLAY.get(x, x.title()) for x in bs[:2]))
    if whole and not a.is_shortener:
        add(LinkSign("brand_impersonation", f"Uses the name {_names(whole)} but isn’t the official website", 0.6,
                     {"brand": _names(whole)}))
    elif embedded and not a.is_shortener:
        add(LinkSign("brand_in_name", f"Has {_names(embedded)} inside its name but isn’t the official website", 0.3,
                     {"brand": _names(embedded)}))
    elif not official_brands and not a.is_shortener:
        # paytrn.com -> paytm.com, hdfcbanl<->hdfcbank: one swap away from an official domain
        name = domain.split(".")[0]
        match = next((d for doms in OFFICIAL.values() for d in sorted(doms)
                      if (n := d.split(".")[0]) != name and len(n) >= 5
                      and (_deglyph(name) == _deglyph(n) or (len(n) >= 6 and _edit_distance(name, n, 1) == 1))), None)
        if match:
            add(LinkSign("lookalike", f"Looks like {match} but is spelled differently", 0.6, {"official": match}))

    if not official_brands and not a.is_shortener and BANKING_WORDS.search(host):
        add(LinkSign("fake_banking", "Looks like an online-banking site, but isn’t a bank’s own website", 0.4))

    tld = host.rsplit(".", 1)[-1]
    if tld in RISKY_TLDS:
        add(LinkSign("risky_tld", f"Ends in “.{tld}”, which scam sites use a lot", 0.2, {"tld": tld}))
    if host.count(".") >= 4:
        add(LinkSign("deep_subdomains", "Has an unusually long chain of sub-addresses", 0.2))
    if not official_brands and not a.is_shortener and SENSITIVE.search(host + path):
        add(LinkSign("sensitive_words", "Asks you to log in, verify, update KYC or claim money", 0.15))
    if shared and (impersonated or SENSITIVE.search(host + path)):
        add(LinkSign("free_hosting", "Made on a free website builder, not a company’s own site", 0.2))
    return a
