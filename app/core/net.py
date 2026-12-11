"""Figuring out the real client IP behind a reverse proxy, safely.

Rate limits, the login brute-force guard and the password-reset throttle all key on the caller's IP. Behind a proxy
(Render, Caddy, nginx, ...) the socket peer is the proxy, and the client IP is carried in the `X-Forwarded-For`
header. That header is a comma-separated chain "client, proxy1, proxy2": each proxy appends the address it received
the request *from*, so the entry our own trusted proxy added is the LAST one, and everything to its left is
attacker-controlled (the client can send any `X-Forwarded-For` it likes).

Taking the FIRST entry (what uvicorn's `--forwarded-allow-ips='*'` does) lets anyone spoof their IP with a header and
sidestep every per-IP limit. So we ignore uvicorn's rewrite and read the chain ourselves, trusting only the last
`TRUSTED_PROXY_HOPS` entries. With one proxy in front (the default on Render) that means the last entry; with no
proxy (local dev) we trust nothing and use the socket peer.
"""
from __future__ import annotations

from fastapi import Request

from app.core.config import get_settings


def client_ip(request: Request) -> str:
    """The caller's IP, trusting only our own reverse proxies. Safe to use as a rate-limit / brute-force key."""
    hops = get_settings().trusted_proxy_hops
    if hops > 0:
        xff = request.headers.get("x-forwarded-for")
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            if parts:
                # The entry our trusted proxy appended is `hops` from the right; anything further left is spoofable.
                return parts[-min(hops, len(parts))]
    return request.client.host if request.client else "unknown"
