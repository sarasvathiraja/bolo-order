"""Login, access rules, rate limiting and security headers.

Order desk (distributor staff):
- Named staff accounts with roles (staff, manager, owner). Passwords are stored only as salted PBKDF2 hashes;
  logging in returns a signed session pass with the person's name and role, valid 12 hours. The password itself
  is never stored in the browser. OPERATOR_PASSWORD creates the first owner account ("owner").
- No password and DEMO_MODE on: the desk is open, so judges can try it. With DEMO_MODE off it refuses to run open.
Retailer chat (the web stand-in for WhatsApp):
- DEMO_MODE on: open, so anyone can try ordering as a sample retailer.
- DEMO_MODE off: only logged-in staff, e.g. taking an order for a retailer who phoned in.
  Real retailers reach the system through WhatsApp, where their phone number identifies them.
"""
import base64
import hashlib
import json
import hmac
import secrets
import threading
import time

from fastapi import HTTPException, Request

from .config import settings

SESSION_HOURS = 12
# Signs session passes. Set SESSION_SECRET to keep staff logged in across restarts or several servers.
_SECRET = (settings.session_secret or secrets.token_hex(32)).encode()

# Roles, lowest to highest. Each role can do everything the roles below it can.
ROLES = ("sales", "staff", "manager", "owner")
ROLE_NAME = {"sales": "Sales", "staff": "Order desk", "manager": "Manager", "owner": "Owner"}
ROLE_NOTE = {"sales": "your shops: reorders due, dues to collect, reminders, taking orders by phone",
             "staff": "orders, product matches, calls, reminders",
             "manager": "everything the order desk can do, plus credit overrides, rejecting, billing and payments",
             "owner": "everything, plus settings, the product list and staff accounts"}
# What each role may do; the server enforces every one of these, the screens only hide what isn't allowed.
PERMS = {
    "sales": {"remind"},
    "staff": {"remind", "match", "approve", "call"},
    "manager": {"remind", "match", "approve", "call", "override", "reject", "export", "payments"},
    "owner": {"remind", "match", "approve", "call", "override", "reject", "export", "payments", "settings"},
}
ALL_PERMS = ("match", "approve", "override", "reject", "export", "payments", "settings", "call", "remind")
TABS = {"sales": ["today", "orders", "agents"], "staff": ["today", "orders", "agents"],
        "manager": ["today", "orders", "agents", "insights"], "owner": ["today", "orders", "agents", "insights", "setup"]}
_ITER = 200_000


def hash_password(password: str) -> str:
    """PBKDF2-SHA256 with a random salt; only this hash is stored, never the password."""
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), _ITER).hex()
    return f"pbkdf2${_ITER}${salt}${digest}"


def check_password(password: str, stored: str) -> bool:
    try:
        _, iters, salt, digest = stored.split("$")
        got = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), int(iters)).hex()
    except (ValueError, AttributeError):
        return False
    return hmac.compare_digest(got, digest)  # constant-time comparison


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(body: str) -> str:
    return hmac.new(_SECRET, f"staff:{body}".encode(), hashlib.sha256).hexdigest()


def issue(user: dict) -> dict:
    """A signed session pass naming the staff member and role, valid 12 hours. No password inside."""
    exp = int(time.time()) + SESSION_HOURS * 3600
    body = f"{exp}.{_b64(json.dumps({'u': user['username'], 'n': user['name'], 'r': user['role']}).encode())}"
    return {"token": f"{body}.{_sign(body)}", "expires_in": SESSION_HOURS * 3600,
            "user": {"username": user["username"], "name": user["name"], "role": user["role"]}}


def read_token(token: str) -> dict | None:
    """The pass's claims if the signature is valid and it hasn't expired; otherwise None."""
    exp, _, rest = (token or "").partition(".")
    payload, _, sig = rest.rpartition(".")
    if not (exp.isdigit() and payload and int(exp) > time.time()):
        return None
    if not hmac.compare_digest(sig, _sign(f"{exp}.{payload}")):
        return None
    try:
        c = json.loads(_unb64(payload))
    except ValueError:
        return None
    return {"username": c["u"], "name": c["n"], "role": c["r"]} if c.get("r") in ROLES else None


def token_from(authorization: str | None, x_operator_token: str | None) -> str:
    return x_operator_token or (authorization[7:] if authorization and authorization.startswith("Bearer ") else "")


def at_least(role: str, needed: str) -> bool:
    return ROLES.index(role) >= ROLES.index(needed)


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
