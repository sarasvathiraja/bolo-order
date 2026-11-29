"""Money and shops for the order desk: one shop's full picture, payment history, reminder log, and the
extra Today blocks (order activity, collections, credit risk, agent activity). Read-only except log_reminder."""
import datetime as dt

from . import agents, orders
from .store import IST, PAYMENT_STATUS, now

REVIEW, READY, WAITING, BILLED = "Needs review", "Ready for billing", "Waiting for retailer", "Exported to billing"
REMINDER_KINDS = ("collections", "reorder", "order_update")


def _pct(r):
    return round(100 * (r.get("outstanding", 0) + r.get("open", 0)) / r["limit"]) if r.get("limit") else None


def _iso(x):
    return x.isoformat() if isinstance(x, dt.datetime) else x


MODES = {"upi": "UPI", "cash": "Cash", "cheque": "Cheque", "bank": "Bank transfer"}


def _payment_row(p, names):
    at = p["at"]
    paid_on = p.get("paid_on") or (at.astimezone(IST).date().isoformat() if isinstance(at, dt.datetime) else None)
    return {"id": p.get("id"), "retailer_id": p["retailer_id"], "shop": names.get(p["retailer_id"], p["retailer_id"]),
            "amount": p["amount"], "at": _iso(at), "by": p.get("by"), "mode": p.get("mode"),
            "mode_name": MODES.get(p.get("mode"), "Not given"), "reference": p.get("reference"), "paid_on": paid_on,
            "notes": p.get("notes"), "status": p.get("status") or PAYMENT_STATUS, "outstanding_after": p.get("outstanding_after"),
            "receipt": p.get("receipt")}


def payments(store, hours=None, rid=None, limit=200, date_from=None, date_to=None, status=None):
    """Payments received, newest recorded first. hours counts back from now by recording time (as Today does);
    date_from / date_to (YYYY-MM-DD) filter by the date the money was paid."""
    q = {"distributor_id": store.did}
    if hours:
        q["at"] = {"$gte": now() - dt.timedelta(hours=hours)}
    if rid:
        q["retailer_id"] = rid
    names = {r["id"]: r["name"] for r in store.retailers()}
    rows = [_payment_row(p, names) for p in store.db.payments.find(q, {"_id": 0}).sort("at", -1).limit(10000)]
    rows = [r for r in rows if (not date_from or (r["paid_on"] or "") >= date_from) and (not date_to or (r["paid_on"] or "") <= date_to)
            and (not status or r["status"] == status)]
    return rows[:limit]


def payment(store, pid):
    p = store.payment(pid)
    if not p:
        raise LookupError("No such payment.")
    r = store.retailer(p["retailer_id"]) or {}
    row = _payment_row(p, {p["retailer_id"]: r.get("name", p["retailer_id"])})
    row["whatsapp"] = orders.whatsapp_link(r, p["receipt"])["link"] if p.get("receipt") and r else None
    return row


def record(store, rid, amount, user, mode, reference=None, paid_on=None, notes=None, key=None):
    """Record money received: lower dues, give it an ID, send the shop a receipt, and log who recorded it.
    The payment is marked "Recorded manually"; nothing here checks that it reached the bank."""
    if not store.retailer(rid):
        raise LookupError("No such shop.")
    today = now().astimezone(IST).date()
    try:
        day = dt.date.fromisoformat(paid_on) if paid_on else today
    except ValueError:
        raise ValueError("Payment date must be a date like 2026-11-30.") from None
    if day > today:
        raise ValueError("Payment date can't be in the future.")
    if day < today - dt.timedelta(days=366):
        raise ValueError("Payment date is more than a year ago. Check the date.")
    if mode not in MODES:
        raise ValueError("Choose how it was paid: UPI, cash, cheque or bank transfer.")
    reference = (reference or "").strip()[:60] or None
    if mode == "cheque" and not reference:
        raise ValueError("Add the cheque number as the reference.")
    by = f'{user["name"]} ({user["role"]})'
    r = store.record_payment(rid, amount, by, mode=mode, reference=reference, paid_on=day.isoformat(),
                             notes=(notes or "").strip()[:200] or None, key=key, by_username=user.get("username"))
    p = r["payment"]
    if not r.get("duplicate"):
        # Same wording as before, so the receipt is translated for Hindi and Tamil shops by the checked templates
        m = store.add_message(rid, "bot", f"₹{amount:,.0f} ka payment mil gaya, dhanyavaad! Naya bakaya ₹{r['outstanding']:,.0f}.",
                              {"notice": True})
        store.set_payment_receipt(p["id"], m["text"])
        p["receipt"] = m["text"]
        store.log_activity("payment", f"Recorded {p['id']}: ₹{amount:,.0f} from {r['name']} by {MODES[mode]}"
                           + (f" (ref {reference})" if reference else "") + f", paid on {day.isoformat()}", user, p["id"])
    return {"outstanding": r["outstanding"], "duplicate": bool(r.get("duplicate")),
            "payment": payment(store, p["id"])}


def log_reminder(store, rid, kind, by=None, text=None):
    if not store.retailer(rid):
        raise ValueError("No such shop.")
    store.db.reminders.insert_one({"distributor_id": store.did, "retailer_id": rid, "kind": kind, "at": now(), "by": by,
                                   "text": text})


def reminders(store, rid=None, hours=None, limit=50):
    q = {"distributor_id": store.did}
    if rid:
        q["retailer_id"] = rid
    if hours:
        q["at"] = {"$gte": now() - dt.timedelta(hours=hours)}
    return [{**{k: v for k, v in r.items() if k != "distributor_id"}, "at": _iso(r["at"])}
            for r in store.db.reminders.find(q, {"_id": 0}).sort("at", -1).limit(limit)]


def shops(store):
    """Every shop with its money position, highest credit use first (the risk list)."""
    out = []
    for x in store.retailers():
        r = store.retailer(x["id"])
        out.append({"id": r["id"], "name": r["name"], "area": r.get("area"), "limit": r.get("limit", 0),
                    "outstanding": r.get("outstanding", 0), "open": r.get("open", 0), "overdue": r.get("overdue", 0),
                    "credit_used_pct": _pct(r)})
    return sorted(out, key=lambda s: -(s["credit_used_pct"] or 0))


def shop_profile(store, rid):
    r = store.retailer(rid)
    if not r:
        raise ValueError("No such shop.")
    orders = [o for o in store.orders() if o["retailer_id"] == rid]
    return {
        "id": r["id"], "name": r["name"], "owner_name": r.get("owner_name"), "area": r.get("area"),
        "phone": r.get("phone") or None, "lang": r.get("lang") or "hinglish", "salesperson": r.get("salesperson"),
        "limit": r.get("limit", 0), "outstanding": r.get("outstanding", 0), "open": r.get("open", 0),
        "overdue": r.get("overdue", 0), "credit_used_pct": _pct(r),
        "available": max(r.get("limit", 0) - r.get("outstanding", 0) - r.get("open", 0), 0),
        "orders": [{"id": o["id"], "at": _iso(o.get("created_at")), "total": o["total"], "status": o["status"],
                    "items": sum(1 for ln in o["lines"] if not ln.get("free") and not ln.get("removed"))} for o in orders[:50]],
        "payments": payments(store, rid=rid, limit=50),
        "reminders": reminders(store, rid=rid),
    }


def dashboard(store, today):
    """Blocks under the KPIs on the owner's and manager's Today screen."""
    by_status = {}
    for o in today:
        by_status[o["status"]] = by_status.get(o["status"], 0) + 1
    all_shops = shops(store)
    p24, p7 = payments(store, hours=24, limit=10000), payments(store, hours=24 * 7, limit=10000)  # same sums as Today
    dues_total = sum(s["outstanding"] for s in all_shops)
    bands = {"high": [s for s in all_shops if (s["credit_used_pct"] or 0) >= 80],
             "watch": [s for s in all_shops if 50 <= (s["credit_used_pct"] or 0) < 80],
             "ok": [s for s in all_shops if (s["credit_used_pct"] or 0) < 50]}
    sent = reminders(store, hours=24, limit=500)
    return {
        "activity": {"orders": len(today), "value": sum(o["total"] for o in today),
                     "by_status": [{"status": k, "count": v} for k, v in sorted(by_status.items())]},
        "collections": {"collected_24h": sum(p["amount"] for p in p24), "collected_7d": sum(p["amount"] for p in p7),
                        "payments_7d": len(p7), "dues": dues_total,
                        "overdue": sum(s["overdue"] for s in all_shops)},
        "risk": {"high": len(bands["high"]), "watch": len(bands["watch"]), "ok": len(bands["ok"]),
                 "top": all_shops[:3]},
        "recent_payments": p7[:5],
        "agents": {"reorder_due": len(agents.reorder_due(store)), "collections_due": len(agents.collections_due(store)),
                   "reminders_24h": len(sent),
                   "by_kind": {k: sum(1 for x in sent if x["kind"] == k) for k in REMINDER_KINDS}},
    }
