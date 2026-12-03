import pytest

from app.models.enums import EntityType
from app.services.normalize import extract_entities, normalize


@pytest.mark.parametrize("raw", ["+91 98765 43210", "9876543210", "09876543210", "+91-98765-43210"])
def test_phone_variants_normalize_to_one_value(raw):
    assert normalize(EntityType.phone, raw) == "+919876543210"


def test_invalid_phone():
    assert normalize(EntityType.phone, "12345") is None


def test_extract_from_message():
    msg = "KYC expired. Call 9876543210 or pay to fraud.kyc@ybl. Visit http://bit.ly/kyc-upd now"
    found = extract_entities(msg)
    assert found[EntityType.phone] == ["+919876543210"]
    assert found[EntityType.upi] == ["fraud.kyc@ybl"]
    assert found[EntityType.url] == ["bit.ly/kyc-upd"]


@pytest.mark.parametrize("text,links", [
    # a pasted JSON response: quotes/brackets are not part of the link, and it's found once
    ('{"url": ["icici-netbanking-secure.xyz/verify"]}, "x": "icici-netbanking-secure.xyz/verify"]}',
     ["icici-netbanking-secure.xyz/verify"]),
    ("visit sbi-kyc.top today", ["sbi-kyc.top"]),
    ("Click sbi-kyc.top. Then pay refund.help@ybl", ["sbi-kyc.top"]),    # full stop ends the sentence, not the link
    ("Update at (bit.ly/kyc-upd).", ["bit.ly/kyc-upd"]),
    ("login at evil.pages.dev/login now", ["evil.pages.dev/login"]),
    ("go to hdfc-update.online/kyc!", ["hdfc-update.online/kyc"]),
    ("see https://www.Example.com/a/?x=1, thanks", ["example.com/a"]),
    ("mail me at someone@gmail.com or pay ram@okaxis", []),     # emails and UPI IDs are not links
    ("Please send to refund.help@ybl", []),                     # "refund.help" is part of a UPI ID, not a site
    ("Pay Rs.500 by 5.30pm, e.g. today. No.1 shop", []),        # not real domain endings
])
def test_links_in_messages(text, links):
    assert extract_entities(text).get(EntityType.url, []) == links
