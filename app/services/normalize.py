"""Find and normalise phone numbers, UPI IDs and URLs so the same scammer always maps to one DB row."""
import re
import unicodedata
from urllib.parse import urlparse

from app.models.enums import EntityType

PHONE_RE = re.compile(r"(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}")  # used on ascii_digits() text
# International numbers must start with + or 00 in text, so amounts and order numbers aren't mistaken for them
INTL_PHONE_RE = re.compile(r"(?<![\w+])(?:\+|00)[1-9][\d \-().]{6,20}\d")
UPI_RE = re.compile(r"\b[\w.\-]{2,256}@[a-zA-Z]{2,64}\b", re.ASCII)  # real UPI IDs are ASCII only


def ascii_digits(text: str) -> str:
    """Turn digits from any script (९८७६, ৯৮৭৬, ...) into 0-9, so a number typed on a Hindi or Bengali
    keyboard matches the same number typed in English. Python's \\d would otherwise accept them as-is."""
    return "".join(str(unicodedata.decimal(c)) if c.isdecimal() and not c.isascii() else c for c in text)
# Links in a message: with http(s):// or www., or bare domains on common endings ("sbi-kyc.top", "bit.ly/x",
# "evil.pages.dev/login"). Not next to "@" (that's an email or UPI ID like refund.help@ybl), and never "Rs.500" or
# "e.g." (not real endings).
# Quotes, brackets and closing punctuation are not part of a link (found when a JSON response was pasted in).
_TLDS = ("com|in|co|net|org|io|app|dev|xyz|top|link|live|shop|online|site|click|vip|me|ly|gl|gd|cc|tk|ml|ga|cf|gq|"
         "buzz|icu|cfd|sbs|page|store|support|help|club|cyou|rest|monster|bond|lol|work|biz|us|uk|tv|to|lk|asia")
URL_RE = re.compile(
    r"\b(?:https?://|www\.)[^\s<>\"'`]+"
    rf"|(?<![@\w.-])(?:[a-z0-9-]+\.)+(?:{_TLDS})(?![a-z0-9@-])(?!\.\w)(?:[/?#][^\s<>\"'`]*)?",
    re.I)
TRAILING_JUNK = ".,;:!?)]}>'\"`"


def normalize_phone(raw: str) -> str | None:
    digits = re.sub(r"[^0-9]", "", ascii_digits(raw))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10 and digits[0] in "6789":
        return "+91" + digits
    return None


def normalize_any_phone(raw: str) -> str | None:
    """A phone number that someone checks or reports: any Indian number, or an international one written with
    + or 00 (scam calls often come from abroad, e.g. +92, +84, +1). Returns E.164 (+<country><number>).

    Without a + or 00 prefix we assume India, so "(763) 274-3899" is read as an Indian mobile. Account
    phone numbers stay Indian-only (normalize_phone)."""
    text = ascii_digits(raw).strip()
    international = text.startswith(("+", "00"))
    digits = re.sub(r"[^0-9]", "", text)
    if international and digits.startswith("00"):
        digits = digits[2:]
    if not international:
        if (indian := normalize_phone(text)):
            return indian
        if len(digits) == 11 and digits[0] == "0" and digits[1] in "23456789":   # landline with STD code: 0484 2345678
            return "+91" + digits[1:]
        return None
    if digits.startswith("91"):
        rest = digits[2:]
        return "+91" + rest if len(rest) == 10 and rest[0] in "23456789" else None
    # E.164: country code + number, 8 to 15 digits in all, never starting with 0
    return "+" + digits if 8 <= len(digits) <= 15 and digits[0] != "0" else None


def normalize_upi(raw: str) -> str | None:
    raw = raw.strip().lower()
    return raw if UPI_RE.fullmatch(raw) and "." not in raw.split("@")[1] else None


def normalize_url(raw: str) -> str | None:
    raw = raw.strip().rstrip(TRAILING_JUNK)
    if not raw.lower().startswith(("http://", "https://")):
        raw = "http://" + raw
    try:
        p = urlparse(raw)
    except ValueError:  # e.g. an unbalanced "[" makes urlparse think it's a broken IPv6 address
        return None
    host = p.netloc.lower()
    labels = host.split(":")[0].split(".")
    if len(labels) < 2 or not all(labels) or any(c.isspace() for c in host):  # needs "name.tld", no empty parts
        return None
    if host.startswith("www.") and "." in host[4:]:  # www.example.com -> example.com, but keep www.com
        host = host[4:]
    return f"{host}{p.path.rstrip('/')}"


NORMALIZERS = {EntityType.phone: normalize_any_phone, EntityType.upi: normalize_upi, EntityType.url: normalize_url}


def normalize(entity_type: EntityType, raw: str) -> str | None:
    return NORMALIZERS[entity_type](raw)


def extract_entities(text: str) -> dict[EntityType, list[str]]:
    found: dict[EntityType, set[str]] = {t: set() for t in EntityType}
    for m in URL_RE.findall(text):
        if (v := normalize_url(m)):
            found[EntityType.url].add(v)
    text_wo_urls = URL_RE.sub(" ", text)
    for m in UPI_RE.findall(text_wo_urls):
        if (v := normalize_upi(m)):
            found[EntityType.upi].add(v)
    digits_text = ascii_digits(text_wo_urls)
    for m in INTL_PHONE_RE.findall(digits_text):
        if (v := normalize_any_phone(m)):
            found[EntityType.phone].add(v)
    for m in PHONE_RE.findall(INTL_PHONE_RE.sub(" ", digits_text)):
        if (v := normalize_phone(m)):
            found[EntityType.phone].add(v)
    return {t: sorted(v) for t, v in found.items() if v}


def canonical_text(text: str) -> str:
    """Undo common filter-dodging tricks: invisible characters ("K\u200bYC"), full-width letters, and extra spaces
    or line breaks ("India  Post", "to\nreceive"). Found by the behaviour tests in tests/test_model_quality.py."""
    text = unicodedata.normalize("NFKC", text)
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Cf")
    return " ".join(text.split())
