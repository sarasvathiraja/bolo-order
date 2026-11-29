"""Login, access rules, rate limiting and security headers.

Order desk (distributor staff):
- OPERATOR_PASSWORD set: staff log in once; the password is exchanged for a signed session pass that
  expires after 12 hours. The password itself is never stored in the browser.
- No password and DEMO_MODE on: the desk is open, so judges can try it. With DEMO_MODE off it refuses to run open.
Retailer chat (the web stand-in for WhatsApp):
- DEMO_MODE on: open, so anyone can try ordering as a sample retailer.
- DEMO_MODE off: only logged-in staff, e.g. taking an order for a retailer who phoned in.
  Real retailers reach the system through WhatsApp, where their phone number identifies them.
"""
import hashlib
import hmac
import secrets
import threading
import time

from fastapi import Header, HTTPException, Request

from .config import settings

SESSION_HOURS = 12
# Signs session passes. Set SESSION_SECRET to keep staff logged in across restarts or several servers.
_SECRET = (settings.session_secret or secrets.token_hex(32)).encode()


def _sign(exp: int) -> str:
    return hmac.new(_SECRET, f"operator:{exp}".encode(), hashlib.sha256).hexdigest()


def login(password: str) -> dict:
    expected = settings.operator_password
    if not expected:
        raise HTTPException(400, "Login is not set up: set OPERATOR_PASSWORD." if not settings.demo_mode
                            else "No login needed in demo mode.")
    if not hmac.compare_digest(password.encode(), expected.encode()):  # constant-time comparison
        raise HTTPException(401, "Wrong password.")
    exp = int(time.time()) + SESSION_HOURS * 3600
    return {"token": f"{exp}.{_sign(exp)}", "expires_in": SESSION_HOURS * 3600}


def _valid(token: str) -> bool:
    exp, _, sig = (token or "").partition(".")
    return exp.isdigit() and int(exp) > time.time() and hmac.compare_digest(sig, _sign(int(exp)))


def require_operator(authorization: str | None = Header(default=None),
                     x_operator_token: str | None = Header(default=None)):
    if not settings.operator_password:
        if settings.demo_mode:
            return "demo-operator"
        raise HTTPException(503, "Set OPERATOR_PASSWORD before running without DEMO_MODE.")
    given = x_operator_token or (authorization[7:] if authorization and authorization.startswith("Bearer ") else "")
    if not _valid(given):
        raise HTTPException(401, "Please log in.")
    return "operator"


def require_retailer_access(authorization: str | None = Header(default=None),
                            x_operator_token: str | None = Header(default=None)):
    """The web chat is open in demo mode; outside it, only staff use it (orders taken by phone)."""
    if settings.demo_mode:
        return "demo"
    return require_operator(authorization, x_operator_token)


class RateLimiter:
    """Token bucket per key (client + route group). In-memory: one process.
    With several instances, the same logic moves to Redis or the API gateway."""

    SWEEP_EVERY = 1000  # checks between clean-ups of idle clients, so memory stays bounded

    def __init__(self):
        self._buckets, self._lock, self._checks = {}, threading.Lock(), 0

    def reset(self):
        with self._lock:
            self._buckets.clear()

    def check(self, key: str, per_minute: int):
        now = time.monotonic()
        with self._lock:
            self._checks += 1
            if self._checks % self.SWEEP_EVERY == 0:  # a bucket idle for 2+ minutes is full again: drop it
                self._buckets = {k: v for k, v in self._buckets.items() if now - v[1] < 120}
            tokens, last = self._buckets.get(key, (per_minute, now))
            tokens = min(per_minute, tokens + (now - last) * per_minute / 60)
            if tokens < 1:
                self._buckets[key] = (tokens, now)
                raise HTTPException(429, "Too many requests. Please wait a moment and try again.")
            self._buckets[key] = (tokens - 1, now)


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    """The caller's IP. Behind a proxy (TRUST_PROXY=true) it's the first X-Forwarded-For address;
    otherwise the header is ignored, because anyone can set it."""
    if settings.trust_proxy:
        fwd = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if fwd:
            return fwd
    return request.client.host if request.client else "unknown"


def rate_limit(group: str, per_minute: int):
    """FastAPI dependency: limit each client (IP) per route group."""

    def dep(request: Request):
        limiter.check(f"{group}:{client_ip(request)}", per_minute)

    return dep


SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; media-src 'self' data: blob:; "
                               "style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
}
