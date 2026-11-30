"""Orders: idempotent submit, operator review with recheck, learning, export, ROI."""
import csv
import io

import datetime as dt
from urllib.parse import quote

from . import seed
from .engine import line_ok, shortlist, units_of
from .store import STALE_ORDER, now

READY, REVIEW, REJECTED, EXPORTED = "Ready for billing", "Needs review", "Rejected", "Exported to billing"
WAITING = "Waiting for retailer"
CANCELLED = "Cancelled by retailer"


IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
CUTOFF_HOUR = 18  # orders confirmed before 6 pm go out the next working day
DAYS_HI = ["Somvar", "Mangalvar", "Budhvar", "Guruvar", "Shukravar", "Shanivar", "Ravivar"]


def delivery_date(at):
    """Next working day (no Sunday delivery); one day later if confirmed after the cut-off."""
    local = at.astimezone(IST)
    d = local.date() + dt.timedelta(days=1 if local.hour < CUTOFF_HOUR else 2)
    while d.weekday() == 6:
        d += dt.timedelta(days=1)
    return d


YES_WORD = {"ta": "ஆமாம்", "hi": "हाँ", "hinglish": "haan"}
DAYS_TA = ["திங்கள்", "செவ்வாய்", "புதன்", "வியாழன்", "வெள்ளி", "சனி", "ஞாயிறு"]
DAYS_HI_DEV = ["सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"]
_NEAR = {"ta": ("நாளை", "நாளை மறுநாள்"), "hi": ("कल", "परसों")}


def delivery_label(d, today=None, lang="hinglish"):
    """The delivery day in the shop's own language: "kal (01 Dec)", "நாளை (01 Dec)", "कल (01 Dec)"."""
    today = today or dt.datetime.now(IST).date()
    gap = (d - today).days
    near = _NEAR.get(lang, ("kal", "parson"))
    days = DAYS_TA if lang == "ta" else DAYS_HI_DEV if lang == "hi" else DAYS_HI
    day = near[0] if gap == 1 else (near[1] if gap == 2 else days[d.weekday()])
    return f"{day} ({d.strftime('%d %b')})"


def scheme_for(sku, unit):
    unit = "carton" if unit == "peti" else unit  # a peti is a carton
    return next((x for x in seed.SCHEMES if x["sku"] == sku and x["unit"] == unit), None)


def free_qty(line):
    sc = scheme_for(line.get("sku"), line.get("unit"))
    return (line["qty"] // sc["buy"]) * sc["free"] if sc and line.get("qty") else 0


def _total(lines, cat):
    return sum(units_of(cat.get(ln["sku"]), ln["qty"] or 0, ln["unit"]) * cat.get(ln["sku"])["price"]
               for ln in lines if ln.get("sku") and cat.get(ln["sku"]) and not ln.get("removed") and not ln.get("free"))


def submit(store, t, conv, retailer, cat):
    """Create the order once per confirmed draft (idempotency key)."""
    existing = store.order_by_key(conv["key"]) if conv.get("key") else None
    if existing or conv.get("submitted"):
        oid = existing["id"] if existing else conv["submitted"]
        return t.say(f"Yeh order pehle hi ban chuka hai: {oid}. Wahi order ID wapas diya, duplicate nahi bana.")
    if old_id := conv.pop("replaces", None):  # an edited order: release the old one first, then check again
        old = store.order(old_id)
        if old and old["status"] in (READY, REVIEW):
            try:
                cancel_by_retailer(store, old, "edited the order (replaced by the next order)")
            except ValueError:
                old = None
        if not old or old["status"] != CANCELLED:
            t.say(f"Order {old_id} ki billing shuru ho chuki thi, isliye naya order alag se bana.")
    with store.order_lock:  # fresh stock check and insert as one step: two orders can't both take the last units
        retailer, cat = store.retailer(retailer["id"]), store.catalogue()
        lines, bar = [], store.match_threshold()
        for ln in conv["draft"]:
            if ln.get("sku") and not cat.get(ln["sku"]):  # product removed from the catalogue meanwhile: unmatched
                ln = {**ln, "sku": None, "none": True, "src": "product removed from catalogue"}
            ok = line_ok(ln, bar)
            keep_sku = ok or (ln.get("sku") and not ln.get("unknown") and not ln.get("ask"))
            lines.append({"phrase": ln.get("phrase"), "said": ln.get("said") or ln.get("phrase"), "sku": ln["sku"] if keep_sku else None,
                          "qty": ln.get("qty"), "unit": ln.get("unit"), "cp": ln.get("cp", ln.get("conf", .2)),
                          "ck": ln.get("ck", ln.get("conf", .2)), "src": ln.get("src", "not matched"), "ok": ok,
                          "cat_chk": ln.get("cat_chk"), "eng": ln.get("eng", "rules"), "ai": ln.get("ai"),
                          "candidates": ln.get("ask") or ([ln["sku"]] if ln.get("sku") else []),
                          "suggest": [] if ln.get("sku") else [p["sku"] for p in shortlist(ln.get("phrase") or "", retailer, [], cat, k=5)]})
        lines.extend(  # scheme: free goods as separate zero-value lines
            {"phrase": "scheme", "sku": ln["sku"], "qty": fq, "unit": ln["unit"], "cp": 1, "ck": 1, "ok": True,
             "free": True, "src": f"free under {scheme_for(ln['sku'], ln['unit'])['buy']}+1 scheme", "eng": "rules",
             "cat_chk": "Scheme rule", "candidates": [ln["sku"]], "suggest": []}
            for ln in list(lines) if ln["ok"] and (fq := free_qty(ln)))
        total = _total(lines, cat)
        over = retailer["outstanding"] + retailer.get("open", 0) + total > retailer["limit"]
        need = {}
        for ln in lines:
            if ln["ok"] and ln["sku"]:
                need[ln["sku"]] = need.get(ln["sku"], 0) + units_of(cat.get(ln["sku"]), ln["qty"], ln["unit"])
        short = [cat.get(k)["name"] for k, v in need.items() if v > cat.get(k)["stock"]]
        clean = all(ln["ok"] for ln in lines) and not short
        policy = store.distributor()["policy"]
        status = READY if policy == "auto" and clean and not over else REVIEW
        reason = "Credit limit exceeded" if over else (f"Stock changed: {', '.join(short)} now short" if short else
                                                        "A line needs review" if not clean else
                                                        ("Policy: review every order" if status == REVIEW else None))
        oid = store.next_order_id()
        created = now()
        order = {"delivery_date": delivery_date(created).isoformat(), "id": oid,
                 "retailer_id": retailer["id"], "retailer_name": retailer["name"], "created_at": created,
                 "lines": lines, "total": total, "over_credit": over, "status": status, "reason": reason,
                 "idempotency_key": conv["key"], "engine": conv.get("engine"), "raw_model_output": conv.get("raw"),
                 "audit": [{"at": now(), "event": f'Retailer confirmed ("{YES_WORD.get(store.language(retailer["id"]), "haan")}"). '
                                                    f'Idempotency key {conv["key"]}. Status: {status}'
                            + (f" ({reason})" if status == REVIEW else "")}]}
        if not store.insert_order(order):  # same confirmed draft arrived twice at once
            dup = store.order_by_key(conv["key"])
            conv.update(submitted=dup["id"], mode="idle")
            return t.say(f"Yeh order pehle hi ban chuka hai: {dup['id']}. Wahi order ID wapas diya, duplicate nahi bana.")
    store.set_last_order(retailer["id"], [[ln["sku"], ln["qty"], ln["unit"]] for ln in lines if ln["sku"]])
    conv.update(submitted=oid, mode="idle")
    items = sum(1 for ln in lines if not ln.get("free"))  # every item the shop asked for, checked or not
    when = delivery_label(dt.date.fromisoformat(order["delivery_date"]))
    if status == READY:
        t.say(f"✅ Order {oid} confirm. {items} item · ₹{total:,.0f}. Delivery {when}. Dhanyavaad!",
              receipt={"id": oid, "items": items, "total": total, "status": status,
                       "delivery": delivery_label(dt.date.fromisoformat(order["delivery_date"]), lang=store.language(retailer["id"]))})
    else:
        amount = f" (₹{total:,.0f})" if total else ""  # no "₹0" while the distributor still has to price it
        t.say(f"⏳ Order {oid}{amount} distributor ki approval ke liye bheja hai. Abhi accept nahi hua hai; "
              f"approve hote hi bata denge.", receipt={"id": oid, "items": items, "total": total, "status": status})
    return order


def notify(store, rid, text):
    store.add_message(rid, "bot", text, {"notice": True})


def approve_line(store, oid, i, sku=None):
    o, cat = store.order(oid), store.catalogue()
    if not o or o["status"] != REVIEW or i >= len(o["lines"]):
        raise ValueError("This line can't be changed now.")
    _approve(store, o, cat, i, sku)
    store.save_order(o, expect_status=REVIEW)
    return o


def _approve(store, o, cat, i, sku=None):
    ln = o["lines"][i]
    sku = sku or ln.get("sku")
    if not sku or not cat.get(sku):
        raise ValueError("Choose a product from the catalogue first.")
    if ln.get("qty") is None:
        raise ValueError("This line has no quantity.")
    corrected = sku != ln.get("sku")
    if corrected:
        phrase = ln["phrase"]
        store.add_alias(o["retailer_id"], phrase, sku)
        ln["src"] = f'{ln["src"]} → corrected by operator'
        ln["learned"] = True
    ln.update(sku=sku, approved=True)
    o["total"] = _total(o["lines"], cat)
    o["audit"].append({"at": now(), "event": f'Line {i + 1} "{ln["phrase"]}": ' + (
        f'corrected to {cat.get(sku)["name"]} and approved; phrase saved for this retailer' if corrected
        else "approved as matched")})


def approve_order(store, oid):
    o, cat = store.order(oid), store.catalogue(exclude_order=oid)
    if not o or o["status"] != REVIEW:
        raise ValueError("Only orders in Needs review can be approved.")
    pending = [i + 1 for i, ln in enumerate(o["lines"]) if not ln["ok"] and not ln.get("approved")]
    if pending:
        raise ValueError(f"Approve or correct line(s) {pending} first.")
    o["audit"].append({"at": now(), "event": "Operator approved the order"})
    o["approved_by_operator"] = True
    short_i = [i for i, ln in enumerate(o["lines"]) if ln.get("sku") and not ln.get("removed")
               and units_of(cat.get(ln["sku"]), ln["qty"], ln["unit"]) > cat.get(ln["sku"])["stock"]]
    short = [cat.get(o["lines"][i]["sku"])["name"] for i in short_i]
    o["total"] = _total(o["lines"], cat)
    retailer = store.retailer(o["retailer_id"], exclude_order=oid)
    o["over_credit"] = retailer["outstanding"] + retailer["open"] + o["total"] > retailer["limit"]
    if short_i and substitutes(cat, o["lines"][short_i[0]]):
        o["audit"].append({"at": now(), "event": f"Recheck: {short[0]} is short; asking the retailer about a substitute"})
        store.save_order(o, expect_status=REVIEW)
        return request_substitution(store, oid, short_i[0], reason="recheck")
    if short:
        o["recheck_failed"] = "Out of stock now: " + ", ".join(short)
        o["audit"].append({"at": now(), "event": "Recheck failed: " + o["recheck_failed"] + ". Stays in Needs review."})
        store.save_order(o, expect_status=REVIEW)
        return o
    o.pop("recheck_failed", None)
    o["audit"].append({"at": now(), "event": f"Rechecked stock, current prices (₹{o['total']:,.0f}) and credit"
                       + (" (over limit, approved as operator override)" if o["over_credit"] else " (within limit)")})
    o["status"] = READY
    o["audit"].append({"at": now(), "event": f"Status: {READY}"})
    store.save_order(o, expect_status=REVIEW)
    o["delivery_date"] = delivery_date(now()).isoformat()
    store.save_order(o, expect_status=READY)
    notify(store, o["retailer_id"], f"✅ Order {oid} accept ho gaya. Total ₹{o['total']:,.0f}. "
                                    f"Delivery {delivery_label(dt.date.fromisoformat(o['delivery_date']))}.")
    return o


def reject_order(store, oid):
    o = store.order(oid)
    if not o or o["status"] != REVIEW:
        raise ValueError("Only orders in Needs review can be rejected.")
    o["status"] = REJECTED
    o["audit"].append({"at": now(), "event": "Operator rejected the order; retailer informed"})
    store.save_order(o, expect_status=REVIEW)
    notify(store, o["retailer_id"], f"Order {oid} distributor ne reject kiya hai. Zarurat ho toh naya order bhejiye.")
    return o


def _cell(v):
    """Stop spreadsheet formula injection: text starting with = + - @ is prefixed with a quote."""
    return "'" + v if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v


def export_csv(store, oid):
    """A billing-ready file (Tally can import CSV via a mapping; a native connector is on the roadmap)."""
    o, cat = store.order(oid), store.catalogue()
    if o and o["status"] == EXPORTED:  # billing twice would double the dues and take the stock twice
        raise ValueError(f"Order {oid} was already exported to billing. It was not exported again.")
    if not o or o["status"] != READY:
        raise ValueError("Only orders ready for billing can be exported.")
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["order_id", "retailer", "sku", "item", "qty", "unit", "units", "rate", "amount"])
    for ln in o["lines"]:
        if not ln.get("sku") or ln.get("removed"):
            continue
        p = cat.get(ln["sku"])
        units = units_of(p, ln["qty"], ln["unit"])
        rate = 0 if ln.get("free") else p["price"]
        w.writerow([_cell(x) for x in (o["id"], o["retailer_name"], p["sku"], p["name"] + (" (free, scheme)" if ln.get("free") else ""),
                                       ln["qty"], ln["unit"], units, rate, units * rate)])
    o["status"] = EXPORTED
    o["audit"].append({"at": now(), "event": "Exported to billing (CSV); retailer outstanding and stock updated"})
    try:
        store.save_order(o, expect_status=READY)  # compare-and-set: of two exports at once, only one bills
    except ValueError:
        if (store.order(oid) or {}).get("status") == EXPORTED:
            raise ValueError(f"Order {oid} was already exported to billing. It was not exported again.") from None
        raise ValueError(f"{STALE_ORDER} Order {oid} was not exported.") from None
    store.bill(o, cat)
    return buf.getvalue()


def metrics(store, settings):
    """North star, input metrics and an ROI estimate for the distributor."""
    os_ = store.orders()
    routine = [o for o in os_ if o["status"] not in (REJECTED, CANCELLED)]
    # Straight through: every line matched, no review, no credit override, no line fixed by staff
    hands_free = [o for o in routine if o["status"] in (READY, EXPORTED) and all(ln["ok"] for ln in o["lines"])
                  and not o.get("over_credit") and not o.get("approved_by_operator")
                  and not any(ln.get("approved") for ln in o["lines"])]
    lines = [ln for o in routine for ln in o["lines"]]
    matched = [ln for ln in lines if ln["ok"] or ln.get("approved")]
    first_time = [ln for ln in lines if ln["ok"] and "clarified" not in ln["src"] and "confirmed" not in ln["src"]]
    u = store.usage_totals()
    cost = (u.get("ai_call", 0) * settings.cost_ai_call + u.get("audio_seconds", 0) / 60 * settings.cost_stt_minute
            + u.get("bot_message", 0) * settings.cost_message + u.get("tts_chars", 0) / 10000 * settings.cost_tts_10k_chars)
    return {
        "north_star": {"label": "Orders placed without manual help", "value": len(hands_free), "total": len(routine),
                       "share": round(100 * len(hands_free) / len(routine)) if routine else 0,
                       "definition": "Every line matched, no review, no credit override and no correction by staff. "
                                     "Out of all orders except rejected or cancelled ones."},
        "orders": len(os_),
        "needs_review": sum(o["status"] == REVIEW for o in os_),
        "line_accuracy": round(100 * len(matched) / len(lines)) if lines else 0,
        "first_time_right": round(100 * len(first_time) / len(lines)) if lines else 0,
        "credit_flags": sum(bool(o.get("over_credit")) for o in os_),
        "learned_aliases": len(store.learned()),
        "open_callbacks": sum(h["status"] == "open" for h in store.handoffs()),
        "minutes_saved": len(hands_free) * settings.minutes_per_manual_order,
        "minutes_per_manual_order": settings.minutes_per_manual_order,
        "cost_total": round(cost, 2),
        "cost_per_order": round(cost / len(os_), 2) if os_ else 0,
        "usage": u,
        "rates": {"ai_call": settings.cost_ai_call, "stt_minute": settings.cost_stt_minute, "message": settings.cost_message,
                  "tts_10k_chars": settings.cost_tts_10k_chars},
    }


# ---------- substitutions: item found short after the order was placed ----------
def price_diff(old, new, line):
    """How much more (positive) or less the substitute costs for the same quantity and unit."""
    q, u = line.get("qty") or 0, line.get("unit")
    return units_of(new, q, u) * new["price"] - units_of(old, q, u) * old["price"]


def price_change(old, new, line):
    d = price_diff(old, new, line)
    return "same price" if abs(d) < 0.5 else f"₹{abs(d):,.0f} {'zyada' if d > 0 else 'kam'}"


def substitutes(cat, line):
    """In-stock items in the same category, closest pack size and price first."""
    p = cat.get(line["sku"])
    alts = [x for x in cat.all() if x["cat"] == p["cat"] and x["sku"] != p["sku"]
            and x["stock"] >= units_of(x, line["qty"] or 0, line["unit"])]
    return [x["sku"] for x in sorted(alts, key=lambda x: (abs(x["rank"] - p["rank"]), abs(x["price"] - p["price"])))]


def request_substitution(store, oid, i, sub_sku=None, reason="operator"):
    """Ask the retailer by voice whether to send a substitute (the 'automatic call')."""
    o, cat = store.order(oid), store.catalogue(exclude_order=oid)
    if not o or o["status"] not in (REVIEW, READY) or i >= len(o["lines"]):
        raise ValueError("Substitutes can be requested only before billing.")
    ln = o["lines"][i]
    if not ln.get("sku") or ln.get("removed"):
        raise ValueError("This line has no product to replace.")
    if reason == "operator":  # the operator found the shelf empty: update stock so later checks agree
        store.set_stock(ln["sku"], 0)
        cat = store.catalogue(exclude_order=oid)
    options = substitutes(cat, ln)
    sub_sku = sub_sku or (options[0] if options else None)
    if not sub_sku or not cat.get(sub_sku):
        raise ValueError("No substitute in stock. Call the retailer or reject the order.")
    old, new = cat.get(ln["sku"]), cat.get(sub_sku)
    o["pending_sub"] = {"line": i, "from": ln["sku"], "to": sub_sku, "prev_status": o["status"], "asked_at": now()}
    prev = o["status"]
    o["status"] = WAITING
    o["audit"].append({"at": now(), "event": f'{old["name"]} out of stock ({"found at recheck" if reason == "recheck" else "marked by operator"}); '
                       f'retailer asked by voice message to accept {new["name"]}'})
    store.save_order(o, expect_status=prev)
    conv = store.conversation(o["retailer_id"])
    conv["sub"] = {"oid": oid, "line": i, "to": sub_sku}
    store.save_conversation(conv)
    new_amt = units_of(new, ln["qty"], ln["unit"]) * new["price"]
    store.add_message(o["retailer_id"], "bot",
                      f'Order {oid}: {old["name"]} ka stock khatam ho gaya. Uski jagah {ln["qty"]} {ln["unit"]} {new["name"]} '
                      f'(₹{new_amt:,.0f}, {price_change(old, new, ln)}) bhej dein? Haan ya nahi?',
                      {"notice": True, "buttons": ["Haan, badal do", "Nahi, hata do"]})
    store.log_usage(o["retailer_id"], "bot_message")
    return o


def recheck_stock(store, sku):
    """Stock of a product went down (the desk edited it): ask the shops with open orders for it right away,
    instead of waiting for someone to approve the order. Returns the order IDs that changed."""
    changed = []
    for o in store.orders():
        if o["status"] not in (REVIEW, READY) or o.get("pending_sub"):
            continue
        cat = store.catalogue(exclude_order=o["id"])
        for i, ln in enumerate(o["lines"]):
            if ln.get("sku") != sku or ln.get("removed") or not cat.get(sku):
                continue
            if units_of(cat.get(sku), ln["qty"], ln["unit"]) <= cat.get(sku)["stock"]:
                continue
            if substitutes(cat, ln):
                o["audit"].append({"at": now(), "event": f'{cat.get(sku)["name"]} stock went down; asking the retailer about a substitute'})
                store.save_order(o, expect_status=o["status"])
                request_substitution(store, o["id"], i, reason="recheck")
            else:
                o["recheck_failed"] = f'Out of stock now: {cat.get(sku)["name"]}'
                o["audit"].append({"at": now(), "event": "Stock went down: " + o["recheck_failed"]})
                store.save_order(o, expect_status=o["status"])
            changed.append(o["id"])
            break
    return changed


def resolve_substitution(store, t, conv, yes: bool):
    sub = conv.pop("sub")
    o, cat = store.order(sub["oid"]), store.catalogue(exclude_order=sub["oid"])
    if not o or o["status"] != WAITING:
        return t.say("Yeh sawaal ab khatam ho gaya hai.")
    ps, ln = o.pop("pending_sub"), o["lines"][sub["line"]]
    old, new = cat.get(ps["from"]), cat.get(ps["to"])
    if yes:
        ln.update(sku=ps["to"], substituted_from=ps["from"], approved=True,
                 src=f'{ln["src"]} · substitute accepted by retailer')
        o["audit"].append({"at": now(), "event": f'Retailer said yes: {old["name"]} replaced by {new["name"]}'})
    else:
        ln.update(removed=True, approved=True, src=f'{ln["src"]} · removed by retailer')
        o["audit"].append({"at": now(), "event": f'Retailer said no: {old["name"]} removed from the order'})
    o["total"] = _total(o["lines"], cat)
    retailer = store.retailer(o["retailer_id"], exclude_order=o["id"])
    o["over_credit"] = retailer["outstanding"] + retailer["open"] + o["total"] > retailer["limit"]
    left = [x for x in o["lines"] if not x.get("removed")]
    short = [x for x in left if x.get("sku") and units_of(cat.get(x["sku"]), x["qty"], x["unit"]) > cat.get(x["sku"])["stock"]]
    if not left:
        o["status"], o["reason"] = REJECTED, "All items removed"
    elif (ps["prev_status"] == READY or o.get("approved_by_operator")) and not short and not o["over_credit"] \
            and all(x["ok"] or x.get("approved") for x in left):
        o["status"], o["reason"] = READY, None
    else:  # say why it still needs a person: the credit limit, or a line to check
        o["status"], o["reason"] = REVIEW, ("Credit limit exceeded" if o["over_credit"] else "Recheck after substitution")
    o["audit"].append({"at": now(), "event": f'Rechecked stock, price (₹{o["total"]:,.0f}) and credit. Status: {o["status"]}'})
    store.save_order(o, expect_status=WAITING)
    if yes:
        t.say(f'Theek hai, {old["name"]} ki jagah {new["name"]} bhejenge. Naya total ₹{o["total"]:,.0f}.')
    else:
        t.say(f'Theek hai, {old["name"]} hata diya. Baaki order bhejenge. Naya total ₹{o["total"]:,.0f}.'
              if left else f'Theek hai, {old["name"]} hata diya. Order mein aur kuch nahi bacha, isliye cancel ho gaya.')


def call_retailer(store, oid):
    o = store.order(oid)
    if not o:
        raise ValueError("Order not found")
    hid = store.add_handoff(o["retailer_id"], o["retailer_name"], f"Order {oid}: please call about a substitute")
    o["audit"].append({"at": now(), "event": f"Operator requested a call to the retailer ({hid})"})
    store.save_order(o)
    return hid


# ---------- retailer changes a placed order (before billing) ----------
def latest_open(store, rid):
    return next((o for o in store.retailer_orders(rid, limit=5) if o["status"] in (READY, REVIEW)), None)


def cancel_by_retailer(store, o, reason):
    prev = o["status"]
    o["status"], o["reason"] = CANCELLED, reason
    o["audit"].append({"at": now(), "event": f"Retailer {reason}; stock and credit released"})
    store.save_order(o, expect_status=prev)


# ---------- proactive reorder reminder (in a pilot: an approved WhatsApp template) ----------
def nudge(store, rid):
    r = store.retailer(rid)
    if not r:
        raise ValueError("Retailer not found")
    cat = store.catalogue()
    items = ", ".join(f"{q} {u} {cat.get(s)['name']}" for s, q, u in r["last"][:3] if cat.get(s))
    last = store.retailer_orders(rid, limit=1)
    days = (now() - last[0]["created_at"]).days if last else None
    since = f"{days} din pehle" if days else "kuch din pehle"
    m = store.add_message(rid, "bot", f"Namaste {r['name']}! Aapka pichla order {since} aaya tha ({items}). Wahi phir bhej dein?",
                          {"notice": True, "buttons": ["Pichli baar jaisa bhej do"]})
    store.log_usage(rid, "bot_message")
    return whatsapp_link(r, m["text"])


def whatsapp_link(retailer, text):
    """Free click-to-chat: opens the distributor's own WhatsApp with the message typed, in the retailer's language.
    No API, template or per-message cost; the distributor presses send."""
    phone = "".join(ch for ch in retailer.get("phone") or "" if ch.isdigit())
    return {"text": text, "link": f"https://wa.me/{phone}?text={quote(text)}"}


def latest_update(store, rid):
    """The newest message the bot sent this retailer (receipt, approval, substitute question), as a WhatsApp link."""
    r = store.retailer(rid)
    m = next((x for x in reversed(store.messages(rid)) if x["who"] == "bot"), None)
    if not r or not m:
        raise ValueError("Nothing to send yet")
    return whatsapp_link(r, m["text"])


# ---------- collecting dues by UPI (free: a standard upi:// link any UPI app opens) ----------
def upi_pay(store, retailer, amount=None):
    d = store.distributor()
    amount = round(amount if amount is not None else retailer["outstanding"], 2)
    if not d.get("upi_id") or amount <= 0:
        return None
    q = {"pa": d["upi_id"], "pn": d["name"], "am": f"{amount:.2f}", "cu": "INR", "tn": f"Bolo Order dues {retailer['id']}"}
    return {"amount": amount, "upi_id": d["upi_id"], "link": "upi://pay?" + "&".join(f"{k}={quote(str(v))}" for k, v in q.items()),
            "demo": d["upi_id"].endswith("@demo")}


def record_payment(store, rid, amount, by=None):
    r = store.record_payment(rid, amount, by)
    if not r:
        raise ValueError("Retailer not found")
    notify(store, rid, f"₹{amount:,.0f} ka payment mil gaya, dhanyavaad! Naya bakaya ₹{r['outstanding']:,.0f}.")
    return r


# ---------- desk edits to one item (before billing): quantity, remove, flag, change product ----------
EDITABLE = (REVIEW, READY)
MAX_QTY = 9999


def _editable_line(store, oid, i):
    o = store.order(oid)
    if not o:
        raise ValueError("Order not found")
    if o["status"] not in EDITABLE:
        raise ValueError("Items can be changed only while the order needs review or is ready for billing.")
    if i < 0 or i >= len(o["lines"]):
        raise ValueError("Item not found")
    ln = o["lines"][i]
    if ln.get("free"):
        raise ValueError("Free scheme items follow the paid item; change that item instead.")
    if ln.get("removed"):
        raise ValueError("This item was removed from the order.")
    return o, ln


def _name(cat, ln):
    p = cat.get(ln.get("sku")) if ln.get("sku") else None
    return p["name"] if p else f'"{ln.get("phrase")}"'


def _sync_free(o, i):
    """Keep the scheme's free line in step with the paid line's quantity (or drop it)."""
    ln = o["lines"][i]
    fq = 0 if ln.get("removed") or not ln.get("sku") else free_qty(ln)
    free = next((x for x in o["lines"] if x.get("free") and not x.get("removed")
                 and x["sku"] == ln.get("sku") and x["unit"] == ln.get("unit")), None)
    if free and fq:
        free["qty"] = fq
    elif free:
        free["removed"] = True
    elif fq:
        sc = scheme_for(ln["sku"], ln["unit"])
        o["lines"].append({"phrase": "scheme", "sku": ln["sku"], "qty": fq, "unit": ln["unit"], "cp": 1, "ck": 1, "ok": True,
                           "free": True, "src": f"free under {sc['buy']}+1 scheme", "eng": "rules", "cat_chk": "Scheme rule",
                           "candidates": [ln["sku"]], "suggest": []})


def _drop_free(o, sku, unit):
    """Remove the free scheme line that belonged to this product and pack."""
    for x in o["lines"]:
        if x.get("free") and not x.get("removed") and x.get("sku") == sku and x.get("unit") == unit:
            x["removed"] = True


def _recheck(store, o, why):
    """After a desk edit: new total at current prices, then credit and stock, as approval checks them.
    A ready order that now fails a check, or was flagged, goes back to Needs review.
    A credit override already approved still stands if the total did not go up."""
    cat = store.catalogue(exclude_order=o["id"])
    was_over, old_total = o.get("over_credit"), o.get("total") or 0
    o["total"] = _total(o["lines"], cat)
    r = store.retailer(o["retailer_id"], exclude_order=o["id"])
    o["over_credit"] = r["outstanding"] + r["open"] + o["total"] > r["limit"]
    credit_problem = o["over_credit"] and not (was_over and o["total"] <= old_total)
    short = [cat.get(ln["sku"])["name"] for ln in o["lines"] if ln.get("sku") and not ln.get("removed") and ln.get("qty")
             and cat.get(ln["sku"]) and units_of(cat.get(ln["sku"]), ln["qty"], ln["unit"]) > cat.get(ln["sku"])["stock"]]
    problem = why or ("Credit limit exceeded" if credit_problem else f"Stock short: {', '.join(short)}" if short else None)
    if o["status"] == READY and problem:
        o["status"], o["reason"] = REVIEW, problem
        o.pop("approved_by_operator", None)
        o["audit"].append({"at": now(), "event": f"Moved back to {REVIEW}: {problem}"})
    elif o["status"] == REVIEW:
        if why:
            o["reason"] = why
        elif o["over_credit"]:
            o["reason"] = "Credit limit exceeded"
        elif o.get("reason") == "Credit limit exceeded":
            o["reason"] = "Within the credit limit now: approve again"
        if short:
            o["recheck_failed"] = "Out of stock now: " + ", ".join(short)
        else:
            o.pop("recheck_failed", None)
    return o


def edit_quantity(store, oid, i, qty):
    o, ln = _editable_line(store, oid, i)
    if not isinstance(qty, int) or qty < 1 or qty > MAX_QTY:
        raise ValueError(f"Quantity must be a whole number from 1 to {MAX_QTY}.")
    old, prev = ln.get("qty"), o["status"]
    if old == qty:
        return o
    ln.update(qty=qty, qty_edited=True)
    _sync_free(o, i)
    o["audit"].append({"at": now(), "event": f'Line {i + 1} {_name(store.catalogue(), ln)}: quantity changed from '
                       f'{old if old is not None else "?"} to {qty} {ln.get("unit") or ""}'.rstrip()})
    _recheck(store, o, None)
    store.save_order(o, expect_status=prev)
    return o


def remove_line(store, oid, i):
    o, ln = _editable_line(store, oid, i)
    if sum(1 for x in o["lines"] if not x.get("removed") and not x.get("free")) <= 1:
        raise ValueError("This is the last item. Reject the order instead.")
    prev = o["status"]
    ln.update(removed=True, approved=True, removed_by_desk=True, src=f'{ln.get("src") or ""} · removed by desk'.lstrip(" ·"))
    _sync_free(o, i)
    o["audit"].append({"at": now(), "event": f'Line {i + 1} {_name(store.catalogue(), ln)}: removed from the order'})
    _recheck(store, o, None)
    store.save_order(o, expect_status=prev)
    return o


def flag_line(store, oid, i, flag=True, note=""):
    o, ln = _editable_line(store, oid, i)
    prev, name = o["status"], _name(store.catalogue(), ln)
    note = (note or "").strip()[:200]
    if flag:
        ln["flagged"] = {"note": note, "at": now()}
        o["audit"].append({"at": now(), "event": f'Line {i + 1} {name}: flagged for review' + (f' ("{note}")' if note else "")})
        _recheck(store, o, f"Flagged for review: {name}" + (f" ({note})" if note else ""))
    else:
        if not ln.pop("flagged", None):
            return o
        o["audit"].append({"at": now(), "event": f'Line {i + 1} {name}: flag cleared'})
        if o["status"] == REVIEW and (o.get("reason") or "").startswith("Flagged for review") \
                and not any(x.get("flagged") for x in o["lines"]):
            o["reason"] = "Credit limit exceeded" if o.get("over_credit") else "Flag cleared: approve again"
    store.save_order(o, expect_status=prev)
    return o


def change_product(store, oid, i, sku):
    """Change the matched product. On a ready order this sends it back to Needs review, so it is approved again."""
    o, ln = _editable_line(store, oid, i)
    if not sku or not store.catalogue().get(sku):
        raise ValueError("Choose a product from the catalogue first.")
    if o["status"] == READY:
        if sku == ln.get("sku"):
            return o
        o["status"], o["reason"] = REVIEW, "Product changed by the desk: approve again"
        o.pop("approved_by_operator", None)
        o["audit"].append({"at": now(), "event": f"Moved back to {REVIEW}: product changed on line {i + 1}"})
        store.save_order(o, expect_status=READY)
    o = store.order(oid)
    if not o or o["status"] != REVIEW:
        raise ValueError(STALE_ORDER)
    ln = o["lines"][i]
    if sku != ln.get("sku"):  # the old product's free scheme line goes with it
        _drop_free(o, ln.get("sku"), ln.get("unit"))
    _approve(store, o, store.catalogue(), i, sku)
    _sync_free(o, i)
    _recheck(store, o, None)
    store.save_order(o, expect_status=REVIEW)
    return o


def whatsapp_for_order(store, oid):
    """The newest message the retailer got about this order (else their newest update), and a note in the history."""
    o = store.order(oid)
    if not o:
        raise ValueError("Order not found")
    r = store.retailer(o["retailer_id"])
    m = next((x for x in reversed(store.messages(o["retailer_id"])) if x["who"] == "bot" and oid in x["text"]), None)
    out = whatsapp_link(r, m["text"]) if m else latest_update(store, o["retailer_id"])
    store.add_audit(oid, "WhatsApp update opened for the retailer")
    return out


def transcript(store, oid):
    """The chat that led to this order: messages since the retailer's previous order, up to this one."""
    o = store.order(oid)
    if not o:
        raise ValueError("Order not found")
    before = [x["created_at"] for x in store.retailer_orders(o["retailer_id"], limit=50) if x["created_at"] < o["created_at"]]
    start = max(before) if before else None
    msgs = [m for m in store.messages(o["retailer_id"], limit=500)
            if m["at"] <= o["created_at"] and (start is None or m["at"] > start)]
    return {"messages": [{"who": m["who"], "text": m["text"], "at": m["at"], "voice": bool(m.get("voice"))} for m in msgs][-40:],
            "recording_kept": False}
