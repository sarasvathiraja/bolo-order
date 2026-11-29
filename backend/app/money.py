"""Money and shops for the order desk: one shop's full picture, payment history, reminder log, and the
extra Today blocks (order activity, collections, credit risk, agent activity). Read-only except log_reminder."""
import datetime as dt

from . import agents
from .store import now

REVIEW, READY, WAITING, BILLED = "Needs review", "Ready for billing", "Waiting for retailer", "Exported to billing"
REMINDER_KINDS = ("collections", "reorder", "order_update")


def _pct(r):
    return round(100 * (r.get("outstanding", 0) + r.get("open", 0)) / r["limit"]) if r.get("limit") else None


def _iso(x):
    return x.isoformat() if isinstance(x, dt.datetime) else x


def payments(store, hours=None, rid=None, limit=200):
    q = {"distributor_id": store.did}
    if hours:
        q["at"] = {"$gte": now() - dt.timedelta(hours=hours)}
    if rid:
        q["retailer_id"] = rid
    names = {r["id"]: r["name"] for r in store.retailers()}
    rows = store.db.payments.find(q, {"_id": 0}).sort("at", -1).limit(limit)
    return [{"retailer_id": p["retailer_id"], "shop": names.get(p["retailer_id"], p["retailer_id"]),
             "amount": p["amount"], "at": _iso(p["at"]), "by": p.get("by")} for p in rows]


def log_reminder(store, rid, kind, by=None):
    if not store.retailer(rid):
        raise ValueError("No such shop.")
    store.db.reminders.insert_one({"distributor_id": store.did, "retailer_id": rid, "kind": kind, "at": now(), "by": by})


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
    p24, p7 = payments(store, hours=24), payments(store, hours=24 * 7)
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
