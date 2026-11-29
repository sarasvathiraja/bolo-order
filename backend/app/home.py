"""Each person's "Today" screen, built around their job. Read-only: actions on it go through the guarded routes.

- Owner: the business at a glance, decisions waiting, shops to watch.
- Manager: decisions that need a manager (credit overrides), payments to collect.
- Order desk: orders to check, products to match, retailers who asked for a call.
- Sales: their own shops: who is due to reorder, who owes money, drafted reminders.
"""
import datetime as dt

from . import agents, money, orders
from .security import ROLE_NAME
from .store import now

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
REVIEW, READY, WAITING = "Needs review", "Ready for billing", "Waiting for retailer"


def _rupee(x):
    """Indian digit grouping: ₹1,06,000."""
    n = f"{round(x):d}"
    head, tail = n[:-3], n[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return "₹" + ",".join(([head] if head else []) + groups + [tail]) if head or groups else f"₹{tail}"


def _greeting(name):
    h = now().astimezone(IST).hour
    part = "Good morning" if h < 12 else "Good afternoon" if h < 17 else "Good evening"
    return f"{part}, {name}"


def _today(store):
    start = now().astimezone(IST).replace(hour=0, minute=0, second=0, microsecond=0)
    return [o for o in store.orders() if agents._at(o) >= start]


def _kpi(label, value, note=None, tone=None, link=None):
    """link: where the card goes when clicked, as an app path (e.g. "orders?show=action")."""
    return {"label": label, "value": value, "note": note, "tone": tone, "link": link}


def _section(sid, title, sub, empty, items):
    return {"id": sid, "title": title, "sub": sub, "empty": empty, "items": items}


def _credit(store, o):
    r = store.retailer(o["retailer_id"]) or {}
    avail = max(r.get("limit", 0) - r.get("outstanding", 0) - (r.get("open", 0) - o["total"]), 0)
    return avail, o["total"] - avail


def _decision_item(store, o, can_override):
    chips, lines = [], []
    if o.get("over_credit"):
        avail, over = _credit(store, o)
        chips.append({"text": f"Over by {_rupee(over)}", "tone": "bad"})
        lines.append(f"{_rupee(o['total'])} order · {_rupee(avail)} credit left")
        if not can_override:
            lines.append("Needs a manager to approve.")
    else:
        chips.append({"text": o.get("reason") or "Needs review", "tone": "warn"})
    to_match = sum(1 for ln in o["lines"] if not ln.get("ok") and not ln.get("approved") and not ln.get("removed"))
    if to_match:
        lines.append(f"{to_match} product{'s' if to_match > 1 else ''} to match")
    n = len(o["lines"])
    return {"retailer_id": o["retailer_id"], "title": o["retailer_name"],
            "subtitle": f"{o['id']} · {_rupee(o['total'])} · {n} line{'s' if n != 1 else ''}",
            "chips": chips, "lines": lines, "draft": None,
            "actions": [{"kind": "open_order", "order_id": o["id"], "label": "Open order"}]}


def _dues_item(row, with_payment):
    actions = [{"kind": "whatsapp", "link": row["link"], "label": "Send reminder on WhatsApp"}]
    if with_payment:
        actions.append({"kind": "record_payment", "retailer_id": row["id"], "label": "Record payment", "amount_hint": row["dues"]})
    return {"retailer_id": row["id"], "title": row["shop"], "subtitle": f"{_rupee(row['dues'])} due",
            "chips": [{"text": f"{row['credit_used_pct']}% of credit used", "tone": "bad" if row["near_limit"] else "mute"}],
            "lines": [], "draft": {"text": row["text"], "lang": row["lang"], "link": row["link"]}, "actions": actions}


def _reorder_item(row, rid_field="id"):
    return {"retailer_id": row[rid_field], "title": row["shop"],
            "subtitle": f"{row['days_since']} days since last order · usually every {row['usual_every_days']}",
            "chips": [{"text": f"{row['overdue_days']} days overdue" if row["overdue_days"] else "Due today", "tone": "warn"}],
            "lines": [f"Usual items: {row['items']}"], "draft": {"text": row["text"], "lang": row["lang"], "link": row["link"]},
            "actions": [{"kind": "whatsapp", "link": row["link"], "label": "Send reminder on WhatsApp"},
                        {"kind": "order_for_shop", "retailer_id": row[rid_field], "label": "Take order for this shop"}]}


def _owner(store, user):
    today, dues = _today(store), agents.collections_due(store)
    review = [o for o in store.orders() if o["status"] == REVIEW]
    collected = sum(p["amount"] for p in store.db.payments.find(
        {"distributor_id": store.did, "at": {"$gte": now() - dt.timedelta(hours=24)}}, {"_id": 0, "amount": 1}))
    near = [d for d in dues if d["near_limit"]]
    return {"kpis": [_kpi("Orders today", str(len(today)), f"{_rupee(sum(o['total'] for o in today))} in value", "info", "orders?when=today"),
                     _kpi("Waiting for a decision", str(len(review)), "credit overrides or unclear lines", "warn" if review else "ok",
                          "orders?show=action"),
                     _kpi("Dues outstanding", _rupee(sum(d["dues"] for d in dues)), f"{len(dues)} shops", None, "money/dues"),
                     _kpi("Collected (24 h)", _rupee(collected), "recorded payments", "ok", "money/payments?hours=24"),
                     _kpi("Shops near credit limit", str(len(near)), "80% or more used", "bad" if near else "ok", "money/risk")],
            "sections": [
                _section("decisions", "Waiting for a decision", "Orders that can't go to billing until someone decides.",
                         "Nothing waiting. Every order went straight through.", [_decision_item(store, o, True) for o in review]),
                _section("watch", "Shops to watch", "Close to their credit limit: worth a call before the next big order.",
                         "No shop is near its credit limit.", [_dues_item(d, True) for d in near])],
            "more": money.dashboard(store, today)}


def _manager(store, user):
    review = [o for o in store.orders() if o["status"] == REVIEW]
    overrides = [o for o in review if o.get("over_credit")]
    dues = agents.collections_due(store)
    return {"kpis": [_kpi("Credit overrides waiting", str(len(overrides)), "only a manager can approve", "bad" if overrides else "ok",
                          "orders?show=action"),
                     _kpi("Other orders in review", str(len(review) - len(overrides)), None,
                          "warn" if len(review) > len(overrides) else "ok", "orders?show=action"),
                     _kpi("Dues to collect", _rupee(sum(d["dues"] for d in dues)), f"{len(dues)} shops", None, "money/dues")],
            "sections": [
                _section("overrides", "Needs your decision", "Over the credit limit: approve the override or reject the order.",
                         "No credit overrides waiting.", [_decision_item(store, o, True) for o in overrides]),
                _section("collect", "Payments to collect", "Highest dues first. Record a payment when it arrives; the shop gets a receipt.",
                         "No dues right now.", [_dues_item(d, True) for d in dues[:6]])],
            "more": money.dashboard(store, _today(store))}


def _staff(store, user):
    action = [o for o in store.orders() if o["status"] in (REVIEW, WAITING)]
    to_match = [o for o in action if any(not ln.get("ok") and not ln.get("approved") and not ln.get("removed") for ln in o["lines"])]
    calls = [h for h in store.handoffs() if h["status"] == "open"]
    ready = [o for o in store.orders() if o["status"] == READY]
    items = [_decision_item(store, o, False) for o in action]
    call_items = [{"retailer_id": h.get("retailer_id"), "title": h["retailer_name"],
                   "subtitle": f'Asked: "{h["text"]}"', "chips": [{"text": "Wants a call", "tone": "warn"}],
                   "lines": [], "draft": None, "actions": [{"kind": "resolve_call", "handoff_id": h["id"], "label": "Mark called"}]}
                  for h in calls]
    return {"kpis": [_kpi("Orders to check", str(len(action)), None, "warn" if action else "ok", "orders?show=action"),
                     _kpi("Lines to match", str(len(to_match)), "products the app wasn't sure about", "warn" if to_match else "ok",
                          "orders?show=action"),
                     _kpi("Retailers to call", str(len(calls)), None, "warn" if calls else "ok", "orders?show=action"),
                     _kpi("Ready for billing", str(len(ready)), "a manager exports them", "info", "orders?show=ready")],
            "sections": [
                _section("queue", "My queue", "Orders waiting for the order desk. Credit overrides go to a manager.",
                         "Queue is clear. New orders arrive here the moment a retailer says \"haan\".", items),
                _section("calls", "Retailers who asked for a call", "Call them, then mark it done.", "No call requests.", call_items)]}


def _sales(store, user):
    mine = {r["id"] for r in store.retailers()
            if (r.get("salesperson") or agents._SEED.get(r["id"], {}).get("salesperson")) == user["username"]}
    if not mine and user.get("demo"):
        mine = {r["id"] for r in store.retailers()}
    reorder = [r for r in agents.reorder_due(store) if r["id"] in mine]
    dues = [d for d in agents.collections_due(store) if d["id"] in mine]
    return {"kpis": [_kpi("My shops", str(len(mine)), None, "info"),
                     _kpi("Due to reorder", str(len(reorder)), "past their usual order day", "warn" if reorder else "ok", "agents"),
                     _kpi("Dues in your shops", _rupee(sum(d["dues"] for d in dues)), f"{len(dues)} shops", None, "agents")],
            "sections": [
                _section("reorder", "Shops to visit or call today", "Past their usual reorder day. Send the reminder, or take the order for them.",
                         "All your shops ordered on time.", [_reorder_item(r) for r in reorder]),
                _section("dues", "Dues to collect on your beat", "A polite reminder with the UPI ID, in the shop's language.",
                         "No dues in your shops.", [_dues_item(d, False) for d in dues])]}


BUILDERS = {"owner": _owner, "manager": _manager, "staff": _staff, "sales": _sales}
SUBS = {"owner": "The business today: orders, money and what needs a decision.",
        "manager": "Decisions only a manager can make, and money to collect.",
        "staff": "Your queue: orders to check, products to match, calls to make.",
        "sales": "Your shops: who to remind, who owes money, orders to take."}


def build(store, user):
    role = user["role"]
    data = BUILDERS[role](store, user)
    return {"role": role, "role_name": ROLE_NAME[role], "name": user["name"], "title": _greeting(user["name"].split(" ")[0]),
            "sub": SUBS[role], **data}


__all__ = ["build", "orders"]
