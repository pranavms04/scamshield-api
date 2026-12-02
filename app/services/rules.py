"""Hand-written red-flag rules. Cheap, explainable, and they catch things a small model misses."""
import re

from app.services.normalize import canonical_text

RULES: list[tuple[str, re.Pattern]] = [
    ("Tries to rush you (\"blocked today\", \"act now\")",
     re.compile(r"\b(blocked|suspend\w*|expire[sd]?|today|immediately|within \d+ ?(hours?|hrs|minutes?)|last chance)\b", re.I)),
    ("Asks you to update KYC, PAN or Aadhaar", re.compile(r"\b(kyc|pan ?card|aadhaar|aadhar)\b", re.I)),
    ("Asks for your OTP, PIN or password", re.compile(r"\b(otp|pin|cvv|password)\b", re.I)),
    ("Promises a prize, cashback or refund", re.compile(r"\b(won|winner|lottery|prize|cashback|refund|reward|lucky)\b", re.I)),
    ("Offers easy money for simple work", re.compile(r"\b(work from home|part[- ]time|earn ₹?\s?\d+|daily income|like videos|youtube likes|task)\b", re.I)),
    ("Says you must pay or enter your PIN to receive money",
     re.compile(r"\b(scan|enter (your )?upi pin|collect request|to receive)\b", re.I)),
    ("Has a short or unusual link", re.compile(r"\b(bit\.ly|tinyurl|t\.co|cutt\.ly|rb\.gy|\.xyz|\.top|\.link)\b", re.I)),
    ("Pretends to be a bank, courier, police or government office",
     re.compile(r"\b(sbi|hdfc|icici|rbi|income tax|customs|police|cbi|fedex|india post|electricity (bill|board))\b", re.I)),
    ("Offers an instant loan with no documents", re.compile(r"\b(instant loan|loan approved|pre-?approved|no documents?)\b", re.I)),
]


def rule_flags(text: str) -> list[str]:
    text = canonical_text(text)
    return [label for label, pattern in RULES if pattern.search(text)]
