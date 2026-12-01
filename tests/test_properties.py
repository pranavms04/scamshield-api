"""Property-based tests for the pure logic: normalisation, rules, scoring and validation.
Hypothesis generates hundreds of random (and nasty edge-case) inputs per test."""
import re

from hypothesis import given, settings
from hypothesis import strategies as st
from pydantic import ValidationError

from app.models.enums import EntityType
from app.schemas.auth import UserCreate, strong_password
from app.schemas.check import CheckRequest
from app.schemas.feedback import FeedbackCreate
from app.schemas.report import ReportCreate
from app.services.normalize import extract_entities, normalize, normalize_phone, normalize_upi, normalize_url
from app.services.reputation import reputation_score
from app.services.risk import verdict_for
from app.services.rules import RULES, rule_flags

PHONE_OUT = re.compile(r"^\+91[6-9][0-9]{9}$")  # ASCII digits only
any_text = st.text(max_size=400)  # includes unicode, emoji, control chars, empty strings
indian_mobile = st.from_regex(r"[6-9][0-9]{9}", fullmatch=True)


# --- Normalisation -----------------------------------------------------------------
@given(any_text)
def test_normalizers_never_crash_and_are_idempotent(raw):
    for etype in EntityType:
        out = normalize(etype, raw)
        if out is not None:
            assert normalize(etype, out) == out, f"{etype}: {raw!r} -> {out!r} not stable"


@given(any_text)
def test_phone_output_format(raw):
    out = normalize_phone(raw)
    assert out is None or PHONE_OUT.fullmatch(out)


@given(indian_mobile, st.sampled_from(["", "+91", "+91 ", "91", "0", "+91-"]), st.sampled_from(["", " ", "-"]))
def test_every_way_of_writing_a_number_maps_to_one_value(digits, prefix, sep):
    written = prefix + digits[:5] + sep + digits[5:]
    assert normalize_phone(written) == "+91" + digits


@given(st.from_regex(r"[a-z0-9][a-z0-9.\-]{1,19}@[a-z]{2,10}", fullmatch=True))
def test_upi_is_case_insensitive(upi):
    assert normalize_upi(upi.upper()) == normalize_upi(upi) == upi


@given(st.from_regex(r"[a-z0-9\-]{1,20}\.(com|in|ly|xyz)(/[a-z0-9\-]{0,10})?", fullmatch=True))
def test_url_scheme_and_www_dont_matter(url):
    base = normalize_url(url)
    assert base is not None
    for variant in (f"http://{url}", f"https://{url}", f"www.{url}", f"HTTPS://WWW.{url}"):
        assert normalize_url(variant).lower() == base.lower()


@given(any_text)
def test_extracted_entities_are_already_normalised(text):
    for etype, values in extract_entities(text).items():
        assert values == sorted(set(values))
        for v in values:
            assert normalize(etype, v) == v


# --- Rules and scoring -------------------------------------------------------------------
@given(any_text)
def test_rule_flags_are_known_labels(text):
    labels = {label for label, _ in RULES}
    flags = rule_flags(text)
    assert set(flags) <= labels and len(flags) == len(set(flags))


@given(st.integers(0, 1000), st.integers(0, 1000))
def test_reputation_score_bounded_and_monotonic(verified, pending):
    s = reputation_score(verified, pending)
    assert 0 <= s <= 1
    assert reputation_score(verified + 1, pending) >= s
    assert reputation_score(verified, pending + 1) >= s
    # a verified report always counts more than a pending one
    assert reputation_score(verified + 1, pending) >= reputation_score(verified, pending + 1)


@given(st.floats(0, 1))
def test_verdict_thresholds(score):
    v = verdict_for(score)
    assert v == ("high_risk" if score >= 0.7 else "suspicious" if score >= 0.4 else "likely_safe")


# --- Validation never crashes with anything but a ValidationError -----------------------
json_values = st.recursive(
    st.none() | st.booleans() | st.integers() | st.floats(allow_nan=False) | st.text(max_size=60),
    lambda children: st.lists(children, max_size=3) | st.dictionaries(st.text(max_size=10), children, max_size=3),
    max_leaves=8,
)


def fuzz_dict(keys):
    return st.dictionaries(st.sampled_from(keys) | st.text(max_size=12), json_values, max_size=len(keys) + 2)


@settings(max_examples=300)
@given(fuzz_dict(["full_name", "email", "phone", "password", "confirm_password", "state", "city", "accept_terms"]))
def test_user_create_only_raises_validation_errors(data):
    try:
        UserCreate.model_validate(data)
    except ValidationError:
        pass


@settings(max_examples=300)
@given(fuzz_dict(["message", "phone", "upi_id", "url", "explain"]))
def test_check_request_only_raises_validation_errors(data):
    try:
        req = CheckRequest.model_validate(data)
    except ValidationError:
        return
    assert any([req.message, req.phone, req.upi_id, req.url])


@settings(max_examples=300)
@given(fuzz_dict(["entity_type", "entity_value", "scam_type", "description", "message_text"]))
def test_report_create_only_raises_validation_errors(data):
    try:
        ReportCreate.model_validate(data)
    except ValidationError:
        pass


@settings(max_examples=300)
@given(fuzz_dict(["category", "rating", "helpful", "verdict", "message", "page", "contact_email"]))
def test_feedback_only_raises_validation_errors(data):
    try:
        FeedbackCreate.model_validate(data)
    except ValidationError:
        pass


@given(st.text(max_size=80))
def test_password_rules_accept_or_explain(pw):
    try:
        assert strong_password(pw) == pw
    except ValueError as e:
        assert str(e).startswith("Password ")


# --- Valid input is always accepted ----------------------------------------------------
names = st.from_regex(r"[A-Z][a-z]{1,12}( [A-Z][a-z]{1,12}){0,2}", fullmatch=True)
emails = st.from_regex(r"[a-z]{3,10}\.[a-z]{2,8}@example\.(com|in)", fullmatch=True)


@given(names, emails, indian_mobile)
def test_any_reasonable_signup_is_accepted(name, email, phone):
    pw = "Zq7!mT#v9Kp"
    u = UserCreate(full_name=name, email=email.upper(), phone=phone, password=pw, confirm_password=pw,
                   state="Kerala", accept_terms=True)
    assert u.email == email and u.phone == "+91" + phone


# --- Regressions found by these tests ------------------------------------------------------
DEVANAGARI = str.maketrans("0123456789", "०१२३४५६७८९")


@given(indian_mobile)
def test_digits_in_other_scripts_match_english_digits(digits):
    assert normalize_phone(digits.translate(DEVANAGARI)) == "+91" + digits
    assert extract_entities(f"कॉल करें {digits.translate(DEVANAGARI)}")[EntityType.phone] == ["+91" + digits]


def test_unbalanced_bracket_in_link_is_not_a_crash():
    assert normalize_url("[") is None and normalize_url("http://[::1") is None
    assert extract_entities("see http://[broken now") == {}


def test_www_only_stripped_from_real_subdomains():
    assert normalize_url("www.com") == "www.com"
    assert normalize_url("https://www.example.com/a/") == "example.com/a"
