"""Shared pieces for the route modules: the database handle and access rules."""
import threading

from fastapi import Depends, HTTPException

from . import ai
from .config import settings
from .security import rate_limit, require_operator, require_retailer_access
from .store import Store

OPERATOR = [Depends(require_operator)]           # distributor staff
RETAILER = Depends(require_retailer_access)      # retailer chat (open only in demo mode)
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
