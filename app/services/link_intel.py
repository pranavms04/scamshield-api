"""Online link checks, added on top of the offline warning signs in link_risk.py.

  * Domain age     public RDAP registry via rdap.org (free, no key). Phishing sites are usually days old.
  * Short links    for KNOWN shorteners only (bit.ly...), read where the link points without opening the page.
  * Safe Browsing  Google's list of dangerous sites, only when GOOGLE_SAFE_BROWSING_KEY is set. Free for
                   non-commercial use; a commercial service needs Google Web Risk instead. Warnings must credit Google.

Safety: the server never opens the links people check (that would let anyone make it visit internal addresses). The
only hosts contacted are rdap.org, Google, and the shortener services listed in link_risk.SHORTENERS.
Every call has a short timeout and a cache; a failure just means that sign is missing, never an error for the user.
"""
import asyncio
import logging
from datetime import UTC, datetime

import httpx
from pydantic import BaseModel, Field

from app.services.cache import TTLCache
from app.services.link_risk import OFFICIAL, SHARED_HOSTS, SHORTENERS, LinkAnalysis, LinkSign, analyze
from app.services.normalize import normalize_url

log = logging.getLogger(__name__)

GOOGLE_ATTRIBUTION = "Advisory provided by Google"
GSB_ENDPOINT = "https://safebrowsing.googleapis.com/v4/threatMatches:find"
# Google's official v4 test pages (listed in the google/safebrowsing reference implementation): always on the list
GOOGLE_TEST_URLS = ["testsafebrowsing.appspot.com/apiv4/ANY_PLATFORM/MALWARE/URL/",
                    "testsafebrowsing.appspot.com/apiv4/ANY_PLATFORM/SOCIAL_ENGINEERING/URL/"]


class GoogleError(Exception):
    def __init__(self, status: int, reason: str):
        self.status, self.reason = status, reason
        hint = {400: "bad request", 403: "key not allowed: is the Safe Browsing API enabled for this key's project "
                     "and the key restricted to it?", 429: "daily quota used up"}.get(status, "")
        super().__init__(f"Google answered {status}" + (f": {reason}" if reason else "") + (f" ({hint})" if hint else ""))
GOOGLE_ADVISORY_URL = "https://developers.google.com/safe-browsing/v4/advisory"
OFFICIAL_DOMAINS = {d for doms in OFFICIAL.values() for d in doms}


class LinkSignOut(BaseModel):
    code: str
    label: str
    params: dict[str, str | int | bool] = Field(default_factory=dict,
                                                description="Details for building the sentence in other languages")


class LinkCheck(BaseModel):
    """What we found about one link. Shown under "Why we think so" and on the Look up page."""
    url: str
    score: float = Field(ge=0, le=1)
    signs: list[LinkSignOut] = Field(default_factory=list)
    expanded_to: str | None = Field(default=None, description="Where a short link really leads")
    domain_age_days: int | None = None
    safe_browsing: bool | None = Field(default=None, description=(
        "true: Google lists it as dangerous; false: Google was asked and doesn't list it; "
        "null: not checked (no key, or Google didn't answer)"))
    attribution: str | None = None


def _combine(signs: list[LinkSign]) -> float:
    p = 1.0
    for s in signs:
        p *= 1 - s.weight
    return round(1 - p, 3)


class LinkIntel:
    def __init__(self, *, network: bool = True, google_key: str = "", timeout: float = 4.0):
        self.network, self.google_key, self.timeout = network, google_key.strip(), timeout
        self._age = TTLCache(24 * 3600, max_items=5000)
        self._expand = TTLCache(24 * 3600, max_items=5000)
        self._gsb = TTLCache(1800, max_items=5000)
        self._rdap_slots = asyncio.Semaphore(2)

    # --- network calls (small, separately testable) ------------------------------------------
    async def _get(self, url: str, *, follow: bool) -> httpx.Response:
        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=follow,
                                     headers={"User-Agent": "ScamShield link checker"}) as c:
            return await c.get(url)

    async def _post(self, url: str, payload: dict, headers: dict[str, str] | None = None) -> httpx.Response:
        async with httpx.AsyncClient(timeout=self.timeout) as c:
            return await c.post(url, json=payload, headers=headers)

    async def domain_age_days(self, domain: str) -> int | None:
        if not self.network or not domain or domain in OFFICIAL_DOMAINS or domain in SHORTENERS:
            return None
        if (hit := self._age.get(domain)) is not None:
            return hit if hit >= 0 else None
        age, definite = -1, False
        try:
            async with self._rdap_slots:  # rdap.org answers 429 to bursts: at most two lookups at a time
                r = await self._get(f"https://rdap.org/domain/{domain}", follow=True)
            if r.status_code == 200:
                definite = True
                for ev in r.json().get("events", []):
                    if ev.get("eventAction") == "registration" and ev.get("eventDate"):
                        born = datetime.fromisoformat(ev["eventDate"].replace("Z", "+00:00"))
                        age = max(0, (datetime.now(UTC) - born).days)
                        break
            elif r.status_code in (400, 404):  # no registry data for this domain or TLD: won't change soon
                definite = True
        except Exception as e:  # timeout, odd JSON: just no age sign this time
            log.info("rdap lookup failed", extra={"extra_fields": {"domain": domain, "error": type(e).__name__}})
        # Remember answers, but not temporary failures (429 Too Many Requests, 5xx, timeouts): a busy minute must not
        # hide every domain's age for a day
        if definite:
            self._age.set(domain, age)
        return age if age >= 0 else None

    async def expand(self, url: str) -> str | None:
        """Follow a short link up to 3 hops, contacting only known shortener hosts."""
        if not self.network:
            return None
        if (hit := self._expand.get(url)) is not None:
            return hit or None
        current, target = url, None
        try:
            for _ in range(3):
                a = analyze(current)
                if not a.is_shortener:
                    break
                r = await self._get(f"https://{current.split('://', 1)[-1]}", follow=False)
                loc = r.headers.get("location")
                if r.status_code not in (301, 302, 303, 307, 308) or not loc:
                    break
                current = loc
                target = normalize_url(loc)
        except Exception as e:
            log.info("short link expansion failed", extra={"extra_fields": {"url": url, "error": type(e).__name__}})
        self._expand.set(url, target or "")
        return target

    @staticmethod
    def _gsb_payload(urls: list[str]) -> dict:
        return {
            "client": {"clientId": "scamshield", "clientVersion": "1.0"},
            "threatInfo": {
                "threatTypes": ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
                "platformTypes": ["ANY_PLATFORM"], "threatEntryTypes": ["URL"],
                # Links are stored without a trailing "/", but Google lists "site/path/" and "site/path" as
                # different entries, so ask about both forms
                "threatEntries": [{"url": f"http://{v}"} for u in urls for v in dict.fromkeys((u, u + "/"))],
            },
        }

    async def _ask_google(self, urls: list[str]) -> set[str]:
        """One Safe Browsing request. The key goes in a header, never the URL, so it can't leak into logs.
        Raises GoogleError with Google's own explanation (e.g. "API key not valid") when the call fails."""
        r = await self._post(GSB_ENDPOINT, self._gsb_payload(urls), headers={"X-Goog-Api-Key": self.google_key})
        if r.status_code != 200:
            try:
                reason = r.json().get("error", {}).get("message", "")
            except ValueError:
                reason = ""
            raise GoogleError(r.status_code, reason)
        return {m["threat"]["url"].split("://", 1)[-1].rstrip("/") for m in r.json().get("matches", [])}

    async def safe_browsing(self, urls: list[str]) -> set[str] | None:
        """URLs Google lists as dangerous. None = Google wasn't asked or didn't answer (no key, quota, bad key,
        network), which must never look like "Google says it's clean"."""
        if not self.network or not self.google_key or not urls:
            return None
        todo = [u for u in urls if self._gsb.get(u) is None]
        if todo:
            try:
                flagged = await self._ask_google(todo)
            except Exception as e:  # not cached: the next check tries again
                detail = str(e) if isinstance(e, GoogleError) else type(e).__name__
                log.warning("safe browsing lookup failed", extra={"extra_fields": {"error": detail}})
                return None
            for u in todo:
                self._gsb.set(u, u.rstrip("/") in flagged)
        return {u for u in urls if self._gsb.get(u)}

    async def log_self_test(self) -> None:
        ok, detail = await self.self_test()
        (log.info if ok else log.warning)(f"Google Safe Browsing: {detail}")

    async def self_test(self) -> tuple[bool, str]:
        """Ask Google about its own test page, which it always lists. Run at startup so the log says plainly
        whether the integration works."""
        if not self.google_key:
            return False, "off (GOOGLE_SAFE_BROWSING_KEY is not set)"
        if not self.network:
            return False, "off (LINK_CHECKS_NETWORK=false)"
        try:
            flagged = await self._ask_google(GOOGLE_TEST_URLS)
        except GoogleError as e:
            return False, f"NOT working: {e}"
        except Exception as e:
            return False, f"NOT working: could not reach Google ({type(e).__name__})"
        if any(u.rstrip("/") in flagged for u in GOOGLE_TEST_URLS):
            return True, "working (Google's test page was flagged as expected)"
        return False, "NOT working: Google answered but didn't flag its own test pages"

    # --- the combined answer -----------------------------------------------------------------
    async def assess(self, url: str) -> LinkCheck:
        a: LinkAnalysis = analyze(url)
        signs = list(a.signs)
        expanded = await self.expand(url) if a.is_shortener else None
        effective = analyze(expanded) if expanded else a
        if expanded:
            signs += [LinkSign(s.code, f"Leads to a site that {s.label[0].lower()}{s.label[1:]}", s.weight,
                               {**s.params, "via_short_link": True})
                      for s in effective.signs if s.code != "shortener"]

        check_age = effective.domain and not any(effective.host == h or effective.host.endswith("." + h) for h in SHARED_HOSTS)
        age, flagged = await asyncio.gather(
            self.domain_age_days(effective.domain) if check_age else asyncio.sleep(0, result=None),
            self.safe_browsing([u for u in (url, expanded) if u]),
        )
        if age is not None and age <= 30:
            signs.append(LinkSign("new_domain", f"This website was created {age} day{'s' if age != 1 else ''} ago", 0.5,
                                  {"days": age}))
        elif age is not None and age <= 180:
            months = max(1, age // 30)
            signs.append(LinkSign("young_domain", f"This website is only {months} month{'s' if months > 1 else ''} old", 0.2,
                                  {"months": months}))
        if flagged:
            signs.append(LinkSign("safe_browsing", "Google Safe Browsing lists this site as dangerous", 0.9))

        return LinkCheck(url=url, score=_combine(signs),
                         signs=[LinkSignOut(code=s.code, label=s.label, params=s.params) for s in signs],
                         expanded_to=expanded, domain_age_days=age,
                         safe_browsing=None if flagged is None else bool(flagged),
                         attribution=GOOGLE_ATTRIBUTION if flagged else None)
