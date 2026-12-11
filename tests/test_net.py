"""The real-client-IP logic that per-IP rate limits and the login/reset guards depend on.

Regression guard for the X-Forwarded-For spoofing bug: with a trusted proxy in front, the client IP must come from
the entry our proxy appended (the last one), never from the attacker-controlled head of the chain.
"""
from types import SimpleNamespace

import pytest

from app.core import config
from app.core.net import client_ip


def _request(headers: dict[str, str], peer: str | None = "10.0.0.1"):
    return SimpleNamespace(
        headers={k.lower(): v for k, v in headers.items()},
        client=SimpleNamespace(host=peer) if peer else None,
    )


@pytest.fixture
def hops(monkeypatch):
    def _set(n: int):
        config.get_settings.cache_clear()
        monkeypatch.setenv("TRUSTED_PROXY_HOPS", str(n))
        # not on Render in tests
        monkeypatch.delenv("RENDER_EXTERNAL_URL", raising=False)
        config.get_settings.cache_clear()
    yield _set
    config.get_settings.cache_clear()


def test_no_proxy_uses_socket_peer(hops):
    hops(0)
    # Even if the client sends a header, with 0 trusted hops we ignore it.
    r = _request({"X-Forwarded-For": "1.2.3.4"}, peer="203.0.113.9")
    assert client_ip(r) == "203.0.113.9"


def test_one_hop_takes_last_entry(hops):
    hops(1)
    r = _request({"X-Forwarded-For": "198.51.100.7, 10.0.0.1"})
    assert client_ip(r) == "10.0.0.1"


def test_spoofed_prefix_is_ignored(hops):
    """An attacker prepends fake IPs; our proxy still appends the true one last."""
    hops(1)
    r = _request({"X-Forwarded-For": "evil, 1.1.1.1, 203.0.113.50"})
    assert client_ip(r) == "203.0.113.50"


def test_each_spoofed_header_does_not_look_like_a_new_client(hops):
    """The whole point: spoofing the header must NOT mint a fresh rate-limit key each request."""
    hops(1)
    keys = {client_ip(_request({"X-Forwarded-For": f"{i}.{i}.{i}.{i}, 203.0.113.50"})) for i in range(1, 20)}
    assert keys == {"203.0.113.50"}


def test_two_hops_takes_second_from_right(hops):
    hops(2)
    r = _request({"X-Forwarded-For": "client, 203.0.113.50, 10.0.0.1"})
    assert client_ip(r) == "203.0.113.50"


def test_missing_header_falls_back_to_peer(hops):
    hops(1)
    r = _request({}, peer="10.0.0.1")
    assert client_ip(r) == "10.0.0.1"


def test_fewer_entries_than_hops_is_safe(hops):
    hops(2)
    r = _request({"X-Forwarded-For": "203.0.113.50"})
    assert client_ip(r) == "203.0.113.50"
