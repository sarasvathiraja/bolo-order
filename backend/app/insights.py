"""Insights drill-downs: the records behind every figure on the Insights screen.

Every list here is built from the same orders, lines, vocabulary, call requests and usage counters that
orders.metrics() reads, with the same rules (the helpers below mirror it line for line). tests/test_insights.py
checks that the totals here always equal GET /api/metrics. Nothing is estimated except where a row says so.
"""
import datetime as dt

from .orders import CANCELLED, EXPORTED, READY, REJECTED, REVIEW
from .store import IST, now


def _utc(t):
    """Stored times are UTC; some test databases hand them back without a time zone."""
    return t.replace(tzinfo=dt.timezone.utc) if t and t.tzinfo is None else t


# ---------- the rules metrics() uses ----------
def counted(o):
    """Orders the main goal and the line figures count: all except rejected or cancelled ones."""
    return o["status"] not in (REJECTED, CANCELLED)


def hands_free(o):
    """Straight through: every line matched, no review, no credit override, no line fixed by staff."""
    return (counted(o) and o["status"] in (READY, EXPORTED) and all(ln["ok"] for ln in o["lines"])
            and not o.get("over_credit") and not o.get("approved_by_operator")
            and not any(ln.get("approved") for ln in o["lines"]))


def line_matched(ln):
    return bool(ln["ok"] or ln.get("approved"))


def asked(ln):
    """The retailer was asked a question about this line (which brand, which pack)."""
    return "clarified" in ln["src"] or "confirmed" in ln["src"]


def line_first_time(ln):
    return bool(ln["ok"] and not asked(ln))


def _share(n, d):
    return round(100 * n / d) if d else 0


def _rate(n, d):
    return {"value": n, "total": d, "share": _share(n, d)}


# ---------- reporting period ----------
PERIOD_LABELS = {1: "Today", 7: "Last 7 days", 30: "Last 30 days"}


def window(days, t=None):
    """[start, end) of the last `days` calendar days in India time, today included (days=1 is today since midnight)."""
    t = t or now()
    start = dt.datetime.combine(t.astimezone(IST).date() - dt.timedelta(days=days - 1), dt.time(), IST)
    return start.astimezone(dt.timezone.utc), t


class PeriodStore:
    """The same store, seeing only records made in [start, end): orders, call requests, learned words and usage.
    Everything else (shops, products, credit) is passed through, so every rule runs unchanged on the period."""

    def __init__(self, store, start, end, days=None):
        self._s, self.start, self.end, self.days = store, start, end, days

    def __getattr__(self, name):
        return getattr(self._s, name)

    def _in(self, t):
        t = _utc(t)
        return t is not None and self.start <= t < self.end

    def orders(self):
        return [o for o in self._s.orders() if self._in(o["created_at"])]

    def handoffs(self):
        return [h for h in self._s.handoffs() if self._in(h["at"])]

    def learned(self, rid=None):
        return [a for a in self._s.learned(rid) if self._in(a.get("at"))]

    def usage_totals(self):
        out = {}
        for u in self._s.db.usage.find({"distributor_id": self._s.did}):
            if self._in(u.get("at")):
                out[u["kind"]] = out.get(u["kind"], 0) + u["amount"]
        return out


def scoped(store, days=None):
    """The store for a period of the last `days` days; the whole store when days is None (all time)."""
    if not days:
        return store
    start, end = window(days)
    return PeriodStore(store, start, end, days)


def previous(store, days):
    """The same length of time just before the period (for a 'vs previous 7 days' comparison)."""
    start, _ = window(days)
    return PeriodStore(store, start - dt.timedelta(days=days), start, days)


def period(store):
    """The reporting period: every order so far, or the chosen last N days."""
    os_ = store.orders()
    first = min((o["created_at"] for o in os_), default=None)
    last = max((o["created_at"] for o in os_), default=None)
    days = getattr(store, "days", None)
    return {"label": PERIOD_LABELS.get(days, f"Last {days} days") if days else "All orders so far", "days": days,
            "start": getattr(store, "start", None), "from": first, "to": last, "as_of": now(), "orders": len(os_)}


def daily(store, days):
    """Main goal day by day over the period (India dates): every day of the period, with real counts (zero when no orders)."""
    s = scoped(store, days)
    by_day = {}
    for o in s.orders():
        if counted(o):
            d = _utc(o["created_at"]).astimezone(IST).date().isoformat()
            n = by_day.setdefault(d, [0, 0])
            n[0] += 1
            n[1] += hands_free(o)
    first = s.start.astimezone(IST).date()
    out = []
    for i in range(days):
        d = (first + dt.timedelta(days=i)).isoformat()
        total, hf = by_day.get(d, (0, 0))
        out.append({"date": d, "total": total, "hands_free": hf, "rate": _share(hf, total) if total else None})
    return {"period": period(s), "days": out}


def _names(store):
    cat = {p["sku"]: p["name"] for p in store.products()}
    shops = {r["id"]: r["name"] for r in store.retailers()}
    return cat, shops


def _staff_steps(o):
    """Audit entries signed by a staff member (approve, correct, override, call)."""
    return [a for a in o.get("audit", []) if a.get("by")]


def _why_not(o):
    """Plain reasons an order is not counted as 'without manual help' (empty when it is)."""
    if not counted(o):
        return [f"Not counted: {o['status'].lower()}"]
    out = []
    if o["status"] not in (READY, EXPORTED):
        out.append(f"Status is {o['status'].lower()}")
    unmatched = sum(not ln["ok"] for ln in o["lines"])
    if unmatched:
        out.append(f"{unmatched} line{'s' if unmatched > 1 else ''} not understood on its own")
    if o.get("over_credit"):
        out.append("Over the credit limit")
    if o.get("approved_by_operator"):
        out.append("Approved by staff")
    fixed = sum(bool(ln.get("approved")) for ln in o["lines"])
    if fixed:
        out.append(f"{fixed} line{'s' if fixed > 1 else ''} checked or changed after the order")
    return out


# ---------- 1. main goal: order by order ----------
def order_breakdown(store):
    os_ = store.orders()
    rows = []
    for o in os_:
        lines = [ln for ln in o["lines"] if not ln.get("free")]  # what the shop said, not free scheme lines
        rows.append({
            "id": o["id"], "retailer_id": o["retailer_id"], "retailer_name": o["retailer_name"], "created_at": o["created_at"],
            "items_understood": sum(line_matched(ln) for ln in lines), "items_total": len(lines),
            "asked_question": any(asked(ln) for ln in lines),
            "staff_intervention": bool(o.get("approved_by_operator") or any(ln.get("approved") for ln in lines) or _staff_steps(o)),
            "staff_steps": [{"at": a["at"], "event": a["event"], "by": a["by"]} for a in _staff_steps(o)],
            "status": o["status"], "counted": counted(o), "hands_free": hands_free(o), "why_not": _why_not(o)})
    n = [r for r in rows if r["counted"]]
    return {"period": period(store), "orders": len(os_), "counted": len(n), "excluded": len(os_) - len(n),
            "hands_free": _rate(sum(r["hands_free"] for r in n), len(n)), "previous": _previous(store), "rows": rows}


def words_sample(store, n=3):
    return [r["phrase"] for r in words(store)["rows"][:n]]


# ---------- 2. item understanding (both line figures) ----------
def line_rows(store):
    cat, _ = _names(store)
    rows = []
    for o in store.orders():
        if not counted(o):
            continue
        for i, ln in enumerate(o["lines"]):
            rows.append({"order_id": o["id"], "retailer_id": o["retailer_id"], "retailer_name": o["retailer_name"],
                         "line": i + 1, "phrase": ln.get("phrase"), "said": ln.get("said"), "sku": ln.get("sku"),
                         "product": cat.get(ln.get("sku")), "qty": ln.get("qty"), "unit": ln.get("unit"),
                         "how": ln["src"], "free": bool(ln.get("free")), "engine": ln.get("eng"),
                         "matched": line_matched(ln), "first_time": line_first_time(ln), "asked": asked(ln),
                         "staff_fixed": bool(ln.get("approved")), "learned": bool(ln.get("learned")), "at": o["created_at"]})
    return {"period": period(store), "lines": len(rows),
            # free scheme lines are added by us, not said by the shop, so they don't count toward the line figures
            "understood": _rate(sum(r["matched"] for r in rows if not r["free"]), sum(not r["free"] for r in rows)),
            "first_time": _rate(sum(r["first_time"] for r in rows if not r["free"]), sum(not r["free"] for r in rows)), "rows": rows}


# ---------- 3. waiting for staff ----------
def review_queue(store):
    t = now()
    rows = []
    for o in store.orders():
        if o["status"] != REVIEW:
            continue
        rows.append({"id": o["id"], "retailer_id": o["retailer_id"], "retailer_name": o["retailer_name"], "total": o["total"],
                     "reason": o.get("recheck_failed") or o.get("reason") or "Needs a check", "created_at": o["created_at"],
                     "waiting_minutes": max(0, round((t - _utc(o["created_at"])).total_seconds() / 60)),
                     "open_lines": sum(not ln["ok"] and not ln.get("approved") for ln in o["lines"])})
    rows.sort(key=lambda r: -r["waiting_minutes"])
    return {"period": {**period(store), "label": "Right now"}, "count": len(rows), "rows": rows}


# ---------- 4. over-credit orders ----------
def _credit_outcome(o):
    if any("operator override" in a["event"] for a in o.get("audit", [])):
        who = next((a.get("by") for a in o["audit"] if "operator override" in a["event"]), None)
        return "Approved over the limit" + (f" by {who}" if who else "") + f" · {o['status'].lower()}"
    return {REVIEW: "Stopped, waiting for a manager", REJECTED: "Rejected", CANCELLED: "Cancelled by the shop",
            "Waiting for retailer": "Waiting for the shop's reply"}.get(o["status"], o["status"])


def credit_orders(store):
    rows = []
    for o in store.orders():
        if not o.get("over_credit"):
            continue
        r = store.retailer(o["retailer_id"], exclude_order=o["id"]) or {}
        used = r.get("outstanding", 0) + r.get("open", 0)
        rows.append({"id": o["id"], "retailer_id": o["retailer_id"], "retailer_name": o["retailer_name"], "created_at": o["created_at"],
                     "order_total": o["total"], "outstanding": r.get("outstanding"), "other_open": r.get("open"), "limit": r.get("limit"),
                     "over_by": round(used + o["total"] - r["limit"], 2) if r else None,
                     "reason": o.get("reason"), "status": o["status"], "outcome": _credit_outcome(o)})
    return {"period": period(store), "count": len(rows), "rows": rows}


# ---------- 5. shop words learned ----------
def _alias_key(a):
    return f"{a['retailer_id']}|{a['phrase']}"


def _uses(orders_, a):
    """Later order lines matched by this saved word (same shop, same words, same product)."""
    return [{"order_id": o["id"], "line": i + 1, "at": o["created_at"], "status": o["status"]}
            for o in orders_ if o["retailer_id"] == a["retailer_id"]
            for i, ln in enumerate(o["lines"])
            if ln.get("phrase") == a["phrase"] and ln.get("sku") == a["sku"] and ln["src"].startswith("learned alias")]


def _origin(orders_, a):
    """The order where staff corrected the match and the word was saved, with who did it (from the audit)."""
    for o in sorted(orders_, key=lambda x: x["created_at"]):
        for i, ln in enumerate(o["lines"]):
            if ln.get("learned") and ln.get("phrase") == a["phrase"] and o["retailer_id"] == a["retailer_id"]:
                ev = next((x for x in o.get("audit", []) if x["event"].startswith(f"Line {i + 1} ") and "phrase saved" in x["event"]), None)
                return {"order_id": o["id"], "line": i + 1, "by": (ev or {}).get("by"), "at": (ev or {}).get("at")}
    return None


def words(store):
    cat, shops = _names(store)
    os_ = store.orders()
    rows = []
    for a in store.learned():
        uses = _uses(os_, a)
        origin = _origin(os_, a)
        rows.append({"key": _alias_key(a), "phrase": a["phrase"], "sku": a["sku"], "product": cat.get(a["sku"]),
                     "retailer_id": a["retailer_id"], "retailer_name": shops.get(a["retailer_id"], a["retailer_id"]),
                     "saved_at": a.get("at"), "approved_by": (origin or {}).get("by") or a.get("approved_by"),
                     "status": "Approved by staff", "origin": origin, "uses": len(uses), "used_in": uses})
    rows.sort(key=lambda r: _utc(r["saved_at"]) or now(), reverse=True)
    return {"period": period(store), "count": len(rows), "rows": rows}


def word(store, key):
    return next((r for r in words(store)["rows"] if r["key"] == key), None)


def remove_word(store, retailer_id, phrase, user=None):
    """Forget a saved shop word; later orders are matched by the catalogue again. Past orders are unchanged.
    The one place a learned word is removed (Insights and Products both call it); the removal is logged."""
    found = store.db.aliases.find_one({"distributor_id": store.did, "retailer_id": retailer_id, "phrase": phrase}, {"_id": 0})
    if not found or not store.remove_learned(retailer_id, phrase):
        raise ValueError("That learned word is not on file any more.")
    store.log_activity("vocabulary", f'Forgot learned word "{phrase}" → {found["sku"]} for shop {retailer_id}', user, found["sku"])
    return found


# ---------- 6. call requests ----------
def callbacks(store):
    rows = [{"id": h["id"], "retailer_id": h["retailer_id"], "retailer_name": h["retailer_name"], "text": h["text"],
             "at": h["at"], "status": h["status"], "resolved_at": h.get("resolved_at")} for h in store.handoffs()]
    return {"period": period(store), "open": sum(r["status"] == "open" for r in rows), "count": len(rows), "rows": rows}


# ---------- estimates ----------
def time_saved(store, settings):
    rows = [{"id": o["id"], "retailer_id": o["retailer_id"], "retailer_name": o["retailer_name"], "created_at": o["created_at"],
             "minutes": settings.minutes_per_manual_order} for o in store.orders() if hands_free(o)]
    return {"period": period(store), "orders": len(rows), "minutes_per_manual_order": settings.minutes_per_manual_order,
            "setting": "MINUTES_PER_MANUAL_ORDER", "assisted_minutes": None,
            "minutes_saved": len(rows) * settings.minutes_per_manual_order, "rows": rows}


COSTED = {  # usage counter → (label, how it's priced, rate setting)
    "ai_call": ("AI model calls", "per call", "cost_ai_call", "COST_AI_CALL_INR", 1),
    "audio_seconds": ("Voice notes turned into text", "per minute of audio", "cost_stt_minute", "COST_STT_MINUTE_INR", 1 / 60),
    "tts_chars": ("Spoken replies", "per 10,000 characters", "cost_tts_10k_chars", "COST_TTS_10K_CHARS_INR", 1 / 10000),
    "bot_message": ("Messages sent to shops", "per message", "cost_message", "COST_MESSAGE_INR", 1),
}


def cost(store, settings):
    u = store.usage_totals()
    rows = []
    for kind, (label, unit, attr, env, scale) in COSTED.items():
        amount = u.get(kind, 0)
        rate = getattr(settings, attr)
        rows.append({"kind": kind, "label": label, "amount": amount, "unit": unit, "rate": rate, "setting": env,
                     "billed_units": amount * scale, "cost": amount * scale * rate})
    other = {k: v for k, v in u.items() if k not in COSTED}
    total = sum(r["cost"] for r in rows)
    n = len(store.orders())
    return {"period": period(store), "rows": rows, "uncosted": other, "orders": n,
            "cost_total": round(total, 2), "cost_per_order": round(total / n, 2) if n else 0}


def summary(store, settings):
    """The same figures as GET /api/metrics, recomputed from the drill-down records (they must agree)."""
    ob, ln, cr, cb = order_breakdown(store), line_rows(store), credit_orders(store), callbacks(store)
    t, c = time_saved(store, settings), cost(store, settings)
    return {"period": period(store), "north_star": ob["hands_free"], "excluded_orders": ob["excluded"],
            "lines": {"understood": ln["understood"], "first_time": ln["first_time"]}, "line_accuracy": ln["understood"]["share"],
            "first_time_right": ln["first_time"]["share"], "needs_review": review_queue(store)["count"],
            "credit_flags": cr["count"], "learned_aliases": words(store)["count"], "word_examples": words_sample(store), "open_callbacks": cb["open"],
            "calls_total": cb["count"], "minutes_saved": t["minutes_saved"], "minutes_per_manual_order": t["minutes_per_manual_order"],
            "cost_per_order": c["cost_per_order"], "cost_total": c["cost_total"], "orders": c["orders"],
            "previous": ob["previous"]}


def _previous(store):
    """Main goal in the period just before this one, only when that period had orders (else None: nothing to compare)."""
    days = getattr(store, "days", None)
    if not days:
        return None
    n = [o for o in previous(store._s, days).orders() if counted(o)]
    return _rate(sum(map(hands_free, n)), len(n)) if n else None
