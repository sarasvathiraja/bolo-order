"""What Setup shows about how the system behaves: the order rules as the code enforces them, and (owner only)
the health of each outside service, read from real configuration and real outcomes. Nothing here is a guess:
a service with no calls yet says so, and keys are never included."""
import datetime as dt

from . import ai
from .config import settings
from .conversation import MAX_FIRST_QTY
from .engine import CONFIDENCE_BAR, THRESHOLD_RANGE
from .observability import metrics as ops_metrics
from .orders import CUTOFF_HOUR
from .store import now

STARTED = now()  # outcome counters below are kept in memory, so they count from this moment

MODES = {
    "auto": {"name": "Auto-ready routine orders",
             "about": "Orders that pass every check go straight to Ready for billing. Anything a check flags waits in Needs review.",
             "effect": "Clean orders need nobody. Staff only see orders with a problem."},
    "review": {"name": "Review every order",
               "about": "Every incoming order waits in Needs review until a person approves it, even when every check passes.",
               "effect": "Nothing reaches billing without a person. Slower, but you see every order."},
}


def rules(store):
    """The business rules applied to every order, with the thresholds the code uses right now.
    The review mode and the match confidence threshold can be changed here; the others are fixed in code."""
    policy = store.distributor().get("policy", "auto")
    threshold = round(store.match_threshold() * 100)
    bar = f"{threshold}%"
    return {
        "policy": policy,
        "match_threshold": threshold,
        "threshold_default": round(CONFIDENCE_BAR * 100),
        "threshold_range": list(THRESHOLD_RANGE),
        "modes": [{"id": k, **v, "active": k == policy} for k, v in MODES.items()],
        "rules": [
            {"id": "credit", "name": "Credit limit check", "state": "Always on",
             "about": "Dues plus unbilled orders plus this order must stay within the shop's credit limit.",
             "config": "Each shop's own limit (see Payments for every shop's limit)",
             "effect": "Over the limit, the order waits in Needs review. Only a manager or owner can approve it, as a credit override."},
            {"id": "confidence", "name": "Product match confidence", "state": "Always on",
             "about": "How sure the system is about the product and the pack size for each line, from the words the shop used.",
             "config": f"At least {bar} for both product and pack size",
             "effect": "Below it, the shop is asked to choose or confirm before ordering. A line still unclear goes to Needs review."},
            {"id": "review", "name": "Human review",
             "state": "Every order" if policy == "review" else "When a check flags the order",
             "about": "When a person must look at an order before billing.",
             "config": MODES[policy]["name"] + " (change it above)",
             "effect": MODES[policy]["effect"]},
            {"id": "availability", "name": "Stock availability", "state": "Always on",
             "about": "Stock on hand minus what open orders already hold.",
             "config": "Checked while ordering, again when the order is placed, and again when staff approve",
             "effect": "Short items: the shop is offered what is in stock or an alternative. Found short later: Needs review."},
            {"id": "quantity", "name": "Quantity check", "state": "Always on",
             "about": "Catches slips such as 50 cartons instead of 5.",
             "config": f"Confirm with the shop at 5 times its usual quantity, or {MAX_FIRST_QTY} or more with no history. "
                       "A missing or zero quantity is asked again",
             "effect": "The shop confirms or corrects the quantity before the order is placed."},
            {"id": "substitution", "name": "Substitution", "state": "Always on",
             "about": "When an item runs out after the order is placed.",
             "config": "Same category, in stock, closest pack size, then closest price",
             "effect": "The shop is asked by voice message, with the price difference. Nothing is swapped without their yes."},
            {"id": "cutoff", "name": "Delivery cut-off", "state": "Always on",
             "about": "When an order is delivered.",
             "config": f"Confirmed before {CUTOFF_HOUR % 12 or 12} pm: next working day. After: the day after. No Sunday delivery",
             "effect": "The shop is told the delivery day in its confirmation."},
        ],
    }


def _since_start(store, kind):
    return store.db.usage.count_documents({"distributor_id": store.did, "kind": kind, "at": {"$gte": STARTED}})


def _last_24h(store, kind):
    return store.db.usage.count_documents({"distributor_id": store.did, "kind": kind,
                                           "at": {"$gte": now() - dt.timedelta(hours=24)}})


def _status(configured, ok, failed, fallback, paused=False):
    if not configured:
        return "off", f"Not set up: using {fallback.lower()}"
    if paused:
        return "bad", f"Paused after errors: using {fallback.lower()} for now"
    if failed and not ok:
        return "bad", f"Failing: every call since restart fell back to {fallback.lower()}"
    if failed:
        return "warn", "Working, with some failures"
    if ok:
        return "ok", "Working"
    return "idle", "Set up, not used since restart (no result yet)"


def health(store):
    """Each outside service: provider, model, set up or not, fallback, and what happened since the server started."""
    snap = ops_metrics.snapshot()
    c, routes = snap["counters"], snap["routes"]
    stt = settings.stt_provider
    stt_model = settings.sarvam_stt_model if stt == "Sarvam" else settings.groq_stt_model if stt else None
    errors = {k.removeprefix("ai_error_"): v for k, v in c.items() if k.startswith("ai_error_")}
    paused = settings.ai_enabled and not ai.breaker.allow()
    svc = [
        {"id": "llm", "name": "Order understanding", "provider": "Groq LLM", "model": settings.groq_model,
         "configured": settings.ai_enabled, "fallback": "Rules engine",
         "ok": c.get("ai_ok", 0), "failed": c.get("ai_fallback", 0), "calls_24h": _last_24h(store, "ai_call"),
         "detail": {"skipped while paused": c.get("ai_skipped_breaker_open", 0), "daily limit reached": c.get("ai_daily_cap_reached", 0),
                    **{f"error {k}": v for k, v in errors.items()}}, "paused": paused},
        {"id": "translate", "name": "Translation", "provider": "Sarvam", "model": settings.sarvam_translate_model,
         "configured": bool(settings.sarvam_api_key), "fallback": "Built-in templates",
         "ok": c.get("translate_ok", 0), "failed": c.get("translate_fallback", 0), "calls_24h": None,
         "detail": {"rejected (changed an amount or ID)": c.get("translate_rejected_changed_values", 0)}},
        {"id": "stt", "name": "Speech to text", "provider": stt or "Sarvam or Groq Whisper", "model": stt_model,
         "configured": bool(stt), "fallback": "Browser speech recognition",
         "ok": _since_start(store, "audio_seconds"), "failed": routes.get("POST /api/chat/audio", {}).get("errors_5xx", 0),
         "calls_24h": _last_24h(store, "audio_seconds"), "detail": {}},
        {"id": "voice", "name": "Voice replies", "provider": settings.tts_provider or "Sarvam", "model": settings.sarvam_tts_model,
         "configured": bool(settings.tts_provider), "fallback": "Browser voice",
         "ok": _since_start(store, "tts_chars"), "failed": routes.get("POST /api/tts", {}).get("errors_5xx", 0),
         "calls_24h": _last_24h(store, "tts_chars"), "detail": {}},
    ]
    for s in svc:
        s["status"], s["status_text"] = _status(s["configured"], s["ok"], s["failed"], s["fallback"], s.pop("paused", False))
        s["detail"] = {k: v for k, v in s["detail"].items() if v}
    api_errors = sum(r["errors_5xx"] for r in routes.values())
    return {
        "since": STARTED.isoformat(),
        "services": svc,
        "ai_budget": {"used_today": ai.budget.used if ai.budget.day == dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d") else 0,
                      "daily_limit": settings.ai_daily_limit or None},
        "server": {"demo_mode": settings.demo_mode, "login_required": bool(settings.operator_password),
                   "database": "In-memory (data is lost on restart)" if type(store.db.client).__module__.startswith("mongomock") else "MongoDB",
                   "requests": sum(r["requests"] for r in routes.values()), "server_errors": api_errors},
        "events": [{**a, "at": a["at"].isoformat()} for a in store.activity(limit=25)],
    }
