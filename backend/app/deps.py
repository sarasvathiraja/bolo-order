"""Shared pieces for the route modules: the database handle and access rules."""
import threading
from typing import Annotated

from fastapi import Depends, Header, HTTPException

from . import ai, staff
from .config import settings
from .security import PERMS, at_least, rate_limit, read_token, token_from
from .store import Store

DEMO_OWNER = {"username": "demo", "name": "Demo owner", "role": "owner", "demo": True}


def current_staff(authorization: str | None = Header(default=None), x_operator_token: str | None = Header(default=None)):
    """Who is calling the order desk: a valid pass for a still-active staff account.
    No OPERATOR_PASSWORD and DEMO_MODE on: the desk is open as the demo owner (a staff pass still works, to try roles).
    Demo accounts never work outside DEMO_MODE."""
    claims = read_token(token_from(authorization, x_operator_token))
    if claims:
        user = store().staff_user(claims["username"])
        if user and user.get("active", True) and (settings.demo_mode or not user.get("demo")):
            return {"username": user["username"], "name": user["name"], "role": user["role"]}
        # A signed pass for an account that was turned off or removed never falls back to the demo owner.
        raise HTTPException(401, "Please log in.")
    if settings.demo_mode and not settings.operator_password:
        return DEMO_OWNER
    if not settings.operator_password and not store().has_real_staff():
        raise HTTPException(503, "Set OPERATOR_PASSWORD before running without DEMO_MODE.")
    raise HTTPException(401, "Please log in.")


def role(needed: str):
    """Route guard: the caller must have at least this role."""

    def dep(user: Annotated[dict, Depends(current_staff)]):
        if not at_least(user["role"], needed):
            raise HTTPException(403, f"This needs a {needed}. You are signed in as {user['name']} ({user['role']}).")
        return user

    return dep


def retailer_access(authorization: str | None = Header(default=None), x_operator_token: str | None = Header(default=None)):
    """The web chat is open in demo mode; outside it, only staff use it (orders taken by phone)."""
    if settings.demo_mode:
        return "demo"
    return current_staff(authorization, x_operator_token)


def allowed(perm: str):
    """Route guard: the caller's role must include this permission."""

    def dep(user: Annotated[dict, Depends(current_staff)]):
        if perm not in PERMS[user["role"]]:
            raise HTTPException(403, f"Your role can't do this. You are signed in as {user['name']} ({user['role']}).")
        return user

    return dep


OPERATOR = [Depends(current_staff)]              # any distributor staff
STAFF = Depends(current_staff)                   # the same, as a value (who did it)
MANAGER = Depends(role("manager"))               # credit overrides, reject, billing, payments
OWNER = Depends(role("owner"))                   # settings, catalogue upload, staff accounts
DESK = Depends(allowed("match"))                 # order-desk work: match lines, substitutes, approve within credit, calls
RETAILER = Depends(retailer_access)              # retailer chat (open only in demo mode)
CHAT_LIMIT = Depends(rate_limit("chat", settings.rate_chat))
VOICE_LIMIT = Depends(rate_limit("voice", settings.rate_voice))
LOGIN_LIMIT = Depends(rate_limit("login", 5))   # slows down password guessing

_store: Store | None = None
_lock = threading.Lock()


def store() -> Store:
    """Connect and seed once, even when the first requests arrive together."""
    global _store
    if _store is None:
        with _lock:
            if _store is None:
                s = Store.connect(settings.mongo_url)
                s.translate = ai.translate_reply  # Sarvam translation when keyed, templates otherwise
                s.seed_if_empty()
                if settings.demo_mode:
                    staff.ensure_demo_staff(s)  # sample accounts so judges can try each role
                _store = s
    return _store


def use_store(s: Store):
    """Tests inject an in-memory store."""
    global _store
    s.translate = ai.translate_reply
    _store = s


def retailer_or_404(rid: str) -> dict:
    r = store().retailer(rid)
    if not r:
        raise HTTPException(404, "Unknown retailer")
    return r


def bad_request(fn, *args, status=400):
    """Run a domain action; its ValueError becomes a clear HTTP error."""
    try:
        return fn(*args)
    except ValueError as e:
        raise HTTPException(status, str(e)) from e
