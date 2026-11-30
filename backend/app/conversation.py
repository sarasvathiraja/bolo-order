"""The retailer conversation: interpret -> clarify -> check -> read back -> "haan" -> order.

Nothing becomes an order without a clear "haan", and never while a
question is still open.
"""
import re
import threading
import uuid

from . import lang, orders
from .engine import (NO_RE, NUM, UNIT_RE, YES_RE, build_rules, is_resolved, norm, numbers, pack_of, parse_segment, unit_name, units_of)


MAX_FIRST_QTY = 50  # confirm unusually large quantities even without order history


def title(s):
    return " ".join(w.capitalize() for w in s.split())


class Turn:
    """Collects the bot's replies for one retailer message."""

    def __init__(self, store, rid):
        self.store, self.rid, self.out = store, rid, []

    def say(self, text, **extra):
        self.out.append(self.store.add_message(self.rid, "bot", text, extra))
        self.store.log_usage(self.rid, "bot_message")


def next_issue(conv, retailer, cat):
    for i, ln in enumerate(conv["draft"]):
        if ln.get("noise"):
            return {"i": i, "type": "repeat"}
        if ln.get("ask") and not ln.get("unknown"):
            return {"i": i, "type": "choose"}
        if ln.get("none") or ln.get("unknown"):
            continue
        if ln.get("qty") is None:
            return {"i": i, "type": "qty"}
        usual = next((x[1] for x in retailer["last"] if x[0] == ln["sku"] and x[2] == ln["unit"]), None)
        if not ln.get("qty_ok") and ((usual and ln["qty"] >= usual * 5) or (not usual and ln["qty"] >= MAX_FIRST_QTY)):
            return {"i": i, "type": "unusual"}
        p = cat.get(ln["sku"])
        if units_of(p, ln["qty"], ln["unit"]) > p["stock"] and not ln.get("stock_ok"):
            can = int(p["stock"] // units_of(p, 1, ln["unit"]))
            if can > 0:
                return {"i": i, "type": "partial", "can": can}
            alts = [x for x in cat.all() if x["cat"] == p["cat"] and x["sku"] != p["sku"]
                    and x["stock"] >= units_of(x, ln["qty"], ln["unit"])]
            alts.sort(key=lambda x: (x["brand"] != p["brand"], abs(x["rank"] - p["rank"])))  # same brand first
            return {"i": i, "type": "stock", "alt": alts[0]["sku"] if alts else None}
    return None


def said(ln, cap=False):
    """The retailer's own words for a line (Tamil or Tanglish as spoken), else the engine's reading."""
    text = ln.get("said") or ln["phrase"]
    return text[:1].upper() + text[1:] if cap and text[:1].isascii() else text


def ask_next(t, conv, retailer, cat):
    q = next_issue(conv, retailer, cat)
    conv["q"] = q
    if not q:
        return readback(t, conv, retailer, cat)
    conv["mode"] = "ask"
    ln = conv["draft"][q["i"]]
    if q["type"] == "repeat":
        prev = conv["draft"][q["i"] - 1] if q["i"] > 0 else None
        if prev and prev.get("sku"):
            t.say(f"{title(cat.get(prev['sku'])['brand'])} ke baad wala item phir se boliye?")
        else:
            t.say("Woh item phir se boliye, naam aur quantity ke saath?")
    elif q["type"] == "choose":
        opts = [cat.get(s) for s in ln["ask"]]
        gone = [p for p in opts if p["stock"] <= 0]
        if gone and len(gone) < len(opts) and ln.get("kind") != "confirm":
            # say which variety is out of stock and offer only the ones we can send
            t.say(", ".join(p["name"] for p in gone) + " abhi stock mein nahi hai.")
            opts = [p for p in opts if p["stock"] > 0]
            ln["ask"] = [p["sku"] for p in opts]
            if len(opts) == 1:
                ln.update(sku=opts[0]["sku"], ask=None, conf=.9, cp=.9, ck=.9, src="only variety in stock",
                          cat_chk=f"Only {opts[0]['name']} in stock")
                t.say(f"Sirf {opts[0]['name']} stock mein hai.")
                return ask_next(t, conv, retailer, cat)
        if ln.get("kind") == "confirm":
            t.say(f'"{said(ln)}" matlab {opts[0]["name"]}? Haan ya nahi?', buttons=["Haan", "Nahi"])
        elif ln.get("kind") == "pack":
            packs = [p["name"].replace(p["name"].rsplit(" ", 2)[0], "").strip() for p in opts]
            bases = {p["name"][: -len(pk)].strip() if pk else p["name"] for p, pk in zip(opts, packs, strict=False)}
            if len(set(packs)) < len(packs) or len(bases) > 1:  # different varieties: say the full names
                names = [p["name"] for p in opts]
                t.say(f"{said(ln, cap=True)} kaunsa chahiye, {' ya '.join(names)}?", buttons=names)
            else:
                t.say(f"{title(opts[0]['brand'])} kaunsa pack, {' ya '.join(packs)}?", buttons=packs)
        else:
            names = [title(p["brand"]) for p in opts]
            t.say(f"{said(ln, cap=True)} kaunsa chahiye, {' ya '.join(names)}?", buttons=names)
    elif q["type"] == "qty":
        t.say(f"{cat.get(ln['sku'])['name']} kitna chahiye?")
    elif q["type"] == "unusual":
        # name the item and why we ask, so the shop knows which line this is about
        t.say(f"{cat.get(ln['sku'])['name']}: {ln['qty']} {ln['unit']}, sahi hai? Yeh aam order se kaafi zyada hai.",
              buttons=["Haan", "Nahi"])
    elif q["type"] == "partial":
        t.say(f"{cat.get(ln['sku'])['name']} sirf {q['can']} {ln['unit']} hai. {q['can']} {ln['unit']} bhej dein? Haan ya nahi?",
              buttons=["Haan", "Nahi"])
    elif q["type"] == "stock":
        name = cat.get(ln["sku"])["name"]
        if q["alt"]:
            t.say(f"{name} ka stock nahi hai. {cat.get(q['alt'])['name']} bhej dein? Haan ya nahi?", buttons=["Haan", "Nahi"])
        else:
            t.say(f"{name} ka stock nahi hai. Yeh item hata diya.")
            conv["draft"].pop(q["i"])
            return ask_next(t, conv, retailer, cat)


def answer(t, conv, retailer, cat, learned, text):
    q, n = conv["q"], norm(text)
    ln = conv["draft"][q["i"]]
    if q["type"] == "repeat":
        new = build_rules(text, retailer, learned, cat, t.store.match_threshold())
        if not new or new[0].get("noise"):
            return t.say("Maaf kijiye, phir se boliye?")
        if new[0].get("qty") is None:
            new[0]["qty"] = ln.get("qty")
        if new[0].get("unit") == "pc" and ln.get("unit"):
            new[0]["unit"] = ln["unit"]
        conv["draft"][q["i"]:q["i"] + 1] = new
    elif q["type"] == "choose" and ln.get("kind") == "confirm":
        if YES_RE.search(n):
            ln.update(sku=ln["ask"][0], ask=None, conf=.95, cp=.95, ck=.95, src="confirmed by retailer",
                     cat_chk=f"Retailer confirmed {cat.get(ln['ask'][0])['name']}")
        elif NO_RE.search(n):
            ln.update(unknown=True, src="unresolved")
            t.say("Theek hai, distributor isko confirm karega.")
        else:
            return t.say("Haan ya nahi boliye.")
    elif q["type"] == "choose":
        opts = [cat.get(s) for s in ln["ask"]]
        gone = [p for p in opts if p["stock"] <= 0]
        if gone and len(gone) < len(opts) and ln.get("kind") != "confirm":
            # say which variety is out of stock and offer only the ones we can send
            t.say(", ".join(p["name"] for p in gone) + " abhi stock mein nahi hai.")
            opts = [p for p in opts if p["stock"] > 0]
            ln["ask"] = [p["sku"] for p in opts]
            if len(opts) == 1:
                ln.update(sku=opts[0]["sku"], ask=None, conf=.9, cp=.9, ck=.9, src="only variety in stock",
                          cat_chk=f"Only {opts[0]['name']} in stock")
                t.say(f"Sirf {opts[0]['name']} stock mein hai.")
                return ask_next(t, conv, retailer, cat)
        ranks = [p["rank"] for p in opts]
        words = n.split()

        def fits(p):
            size = p["name"].split()[-2] if p["name"].split()[-1] in ("g", "kg", "ml", "L") else None
            return (p["brand"] in n or any(len(a) > 3 and a in n for a in p["al"]) or (size and size in words)
                    or (any(w in n for w in ("bada", "bade", "badi")) and p["rank"] == max(ranks))
                    or (any(w in n for w in ("chhota", "chota", "chhote")) and p["rank"] == min(ranks)))
        # the option named most fully wins ("Saffola Gold 1 L" is Gold, not the first Saffola in the list)
        pick = next((p for p in opts if norm(p["name"]) in n), None)
        if not pick:
            scored = sorted(((sum(w in words for w in norm(p["name"]).split() if not w.isdigit()), p) for p in opts if fits(p)),
                            key=lambda x: -x[0])
            pick = scored[0][1] if scored and (len(scored) == 1 or scored[0][0] > scored[1][0]) else None  # a tie: ask again
        # a spoken pack size, also as number words: "oru liter" = "ek liter" = 1 L
        spoken = " ".join(str(NUM[w]) if w in NUM else w for w in words)
        pk = pack_of(spoken)
        if pk and (not pick or ln.get("kind") == "pack"):
            pick = next((p for p in opts if p["name"].lower().endswith(f" {pk[0]} {pk[1]}".lower())), pick)
        if pick and pk:  # a quantity said with it ("1 liter 30 packet") updates the line
            rest = parse_segment(re.sub(r"\d+(?:\.\d+)?\s*(ml|l|lt|ltr|litre|liter|litres|liters|kg|kilo|g|gm|gram|grams)\b", " ", spoken))
            if rest and rest.get("qty"):
                ln.update(qty=rest["qty"], unit=rest["unit"] if rest["unit"] != "pc" else ln.get("unit", "pc"))
        if pick:
            ln.update(sku=pick["sku"], ask=None, conf=.95, cp=.95, ck=.95, src="clarified by retailer",
                     cat_chk=f"Retailer chose {pick['name']}")
        elif NO_RE.search(n):  # "illa" / "nahi": not this item at all
            conv["draft"].pop(q["i"])
            t.say("Theek hai, woh item hata diya.")
            if not conv["draft"]:
                conv.update(mode="idle", draft=None)
                return t.say("Order mein kuch nahi bacha, isliye order cancel kar diya.")
        else:  # keep asking, with buttons, rather than send an item nobody chose
            names = [p["name"] for p in opts]
            return t.say("Samajh nahi aaya. " + " ya ".join(names) + "?", buttons=names)
    elif q["type"] == "qty":
        num = next((int(w) for w in numbers(n).split() if w.isdigit() and int(w) > 0), None) or (2 if "do" in n.split() else None)
        if not num:
            return t.say("Kitna? Number boliye.")
        ln.update(qty=num, qty_ok=True)
        unit = next((w for w in n.split() if UNIT_RE.match(w)), None)
        if unit:  # "anju petti" = 5 cartons, not 5 pieces
            ln["unit"] = unit_name(unit)
    elif q["type"] == "unusual":
        num = next((int(w) for w in numbers(n).split() if w.isdigit()), None)
        if num:
            ln.update(qty=num, qty_ok=True)
        elif YES_RE.search(n):
            ln["qty_ok"] = True
        else:
            ln["qty"] = None
    elif q["type"] == "partial":
        if YES_RE.search(n):
            ln.update(qty=q["can"], stock_ok=True, src=ln.get("src", "") + " · partial stock accepted")
        else:
            conv["draft"].pop(q["i"])
            t.say("Theek hai, woh item hata diya.")
    elif q["type"] == "stock":
        if YES_RE.search(n) and q.get("alt"):
            ln.update(sku=q["alt"], stock_ok=True, conf=.95, cp=.95, ck=.95, src="alternative accepted by retailer")
        else:
            conv["draft"].pop(q["i"])
            t.say("Theek hai, woh item hata diya.")
    ask_next(t, conv, retailer, cat)


def totals(conv, retailer, cat):
    lines = [ln for ln in conv["draft"] if is_resolved(ln)]
    total = sum(units_of(cat.get(ln["sku"]), ln["qty"], ln["unit"]) * cat.get(ln["sku"])["price"] for ln in lines)
    used = retailer["outstanding"] + retailer.get("open", 0)  # unbilled orders count against credit too
    return total, max(retailer["limit"] - used, 0), used + total > retailer["limit"]


def readback(t, conv, retailer, cat):
    d = conv["draft"]
    if not d:
        conv["mode"] = "idle"
        return t.say("Order khaali hai. Kya bhejna hai?")
    conv["mode"] = "confirm"
    total, avail, over = totals(conv, retailer, cat)
    rows, said = [], []
    for ln in d:
        if is_resolved(ln):
            p = cat.get(ln["sku"])
            amt = units_of(p, ln["qty"], ln["unit"]) * p["price"]
            rows.append({"qty": ln["qty"], "unit": ln["unit"], "name": p["name"], "phrase": ln.get("said") or ln["phrase"],
                         "amount": amt, "status": "ok"})
            said.append(f"{ln['qty']} {ln['unit']} {p['name']}")
        else:
            rows.append({"qty": ln.get("qty"), "unit": ln["unit"], "name": None, "phrase": ln.get("said") or ln["phrase"], "amount": 0,
                         "status": "not in catalogue" if ln.get("none") else "clarification needed"})
    unk = len(d) - len(said)
    note = ""
    if unk:
        note += f" {unk} item pehchana nahi gaya, distributor check karega."
    for ln in d:  # trade scheme: show the free goods, or how close the retailer is to them
        sc = is_resolved(ln) and orders.scheme_for(ln["sku"], ln["unit"])
        if sc and ln["qty"] >= sc["buy"]:
            note += f" Scheme: {orders.free_qty(ln)} {ln['unit']} {cat.get(ln['sku'])['name']} free."
        elif sc and ln["qty"] >= sc["buy"] - 2:
            note += (f" Offer: {sc['buy']} {ln['unit']} par {sc['free']} {ln['unit']} free. "
                     f"{sc['buy'] - ln['qty']} {ln['unit']} aur lene par {sc['free']} free milega.")
    if over:
        over_by = retailer["outstanding"] + retailer.get("open", 0) + total - retailer["limit"]
        note += (f" Aapki credit limit se ₹{over_by:,.0f} zyada hai, isliye order distributor approval ke liye jayega."
                 " Limit ke andar chahiye toh 'limit ke andar' boliye.")
    # nothing priced yet (only names the distributor must check): say that, not "0 item · Total ₹0"
    short = (f"{len(said)} item · Total ₹{total:,.0f}." if said else "") + note + " Order bhej doon?"
    short = short.strip()
    speech = ((", ".join(said) + f". Total ₹{total:,.0f}.") if said else "") + note + " Order bhej doon? Haan ya badlo?"
    speech = speech.strip()
    conv["card"] += 1
    t.say(short, speech=speech, card={"rows": rows, "total": total, "outstanding": retailer["outstanding"] + retailer.get("open", 0),
                                      "available": avail, "over": over, "id": conv["card"]}, buttons=["Haan", "Badlo"])


def _merge_same(lines):
    """ "Lifebuoy 5 carton aur Lifebuoy 2 carton" in one message = 7 cartons; a bare number is not an item."""
    out = []
    for ln in lines:
        if not ln.get("noise") and not ln.get("sku") and not ln.get("ask") and not (ln.get("phrase") or "").strip():
            continue
        twin = next((x for x in out if ln.get("sku") and x.get("sku") == ln["sku"] and x.get("unit") == ln.get("unit")), None)
        if twin and twin.get("qty") and ln.get("qty"):
            twin["qty"] += ln["qty"]
        else:
            out.append(ln)
    return out


def start_draft(t, conv, retailer, cat, lines, engine):
    lines = _merge_same(lines or [])
    if not lines or all((ln.get("none") or ln.get("noise")) and ln.get("qty") is None for ln in lines):
        conv["mode"] = "idle"
        top = [cat.get(x[0]) for x in retailer["last"][:5]]
        return t.say("Maaf kijiye, phir se boliye?", buttons=[f"{p['al'][0]} {x[1]} {x[2]}" for p, x in zip(top, retailer["last"], strict=False)])
    conv.update(draft=lines, key=uuid.uuid4().hex[:12], submitted=None, engine=engine)
    ask_next(t, conv, retailer, cat)


# ---------- questions a retailer asks besides placing an order ----------
BALANCE_RE = re.compile(r"\b(balance|udhaar|udhar|bakaya|baaki|baki|outstanding|credit|limit|hisaab|hisab)\b")
STATUS_RE = re.compile(r"\b(kahan|kaha|status|kab|aaya|aayega|pahuncha|pahunchega|delivery|dispatch)\b")
HUMAN_RE = re.compile(r"(baat karni|baat karna|baat karao|baat kara|call karo|call kijiye|phone karo|insaan|manager|seth|"
                      r"distributor se baat|talk to)")
STATUS_HI = {"Ready for billing": "billing ke liye taiyaar hai", "Exported to billing": "billing ho gayi hai, dispatch hoga",
             "Needs review": "distributor ki approval ka intezaar hai", "Rejected": "reject hua hai",
             "Cancelled by retailer": "cancel ho gaya hai", "Waiting for retailer": "aapke jawab ka intezaar hai"}
HISTORY_RE = re.compile(r"\b(mere orders|my orders|orders dikhao|order history|history|en orders|ella orders|orders)\b")
CANCEL_RE = re.compile(r"\b(order cancel|cancel karo|cancel kar do|cancel kardo|cancel)\b")
EDIT_RE = re.compile(r"\b(order badalna|order badal|order change|change order|badalna|order edit)\b")
LANG_RE = {"ta": re.compile(r"\btamil\b|தமிழ்"), "hi": re.compile(r"\bhindi\b|हिंदी|हिन्दी"), "hinglish": re.compile(r"\bhinglish\b")}


def intent(n):
    """Recognise balance, order-status and talk-to-a-person requests (not orders)."""
    if HUMAN_RE.search(n):
        return "human"
    if len(n.split()) <= 5 and EDIT_RE.search(n):
        return "edit"
    if len(n.split()) <= 5 and CANCEL_RE.search(n) and "order" in n:
        return "cancel"
    if HISTORY_RE.search(n) and not any(ch.isdigit() for ch in n):
        return "status"
    if any(ch.isdigit() for ch in n):
        return None
    if BALANCE_RE.search(n):
        return "balance"
    if STATUS_RE.search(n) and "order" in n:
        return "status"
    return None


def reply_intent(store, t, kind, retailer, text):
    if kind == "balance":
        avail = retailer["limit"] - retailer["outstanding"] - retailer.get("open", 0)
        pending = f" Billing ke liye pending orders: ₹{retailer['open']:,.0f}." if retailer.get("open") else ""
        text = (f"Aapka bakaya ₹{retailer['outstanding']:,.0f} hai.{pending} Credit limit ₹{retailer['limit']:,.0f} hai, "
                f"toh abhi ₹{max(avail, 0):,.0f} tak ka order bhej sakte hain.")
        pay = orders.upi_pay(store, retailer)
        if pay:  # the three figures the pay card shows side by side
            pay = {**pay, "dues": retailer["outstanding"], "unbilled": retailer.get("open", 0), "available": max(avail, 0)}
            text += f" UPI se abhi bhar sakte hain: ₹{retailer['outstanding']:,.0f}."
        t.say(text, pay=pay)
    elif kind == "status":
        recent = store.retailer_orders(retailer["id"])
        if not recent:
            return t.say("Abhi aapka koi order nahi mila. Naya order boliye.")
        o = recent[0]
        msg = f"Aapka order {o['id']} (₹{o['total']:,.0f}) {STATUS_HI.get(o['status'], o['status'])}."
        if len(recent) > 1:
            msg += " Pichle orders: " + ", ".join(f"{x['id']} {STATUS_HI.get(x['status'], x['status'])}" for x in recent[1:]) + "."
        t.say(msg)
    elif kind in ("cancel", "edit"):
        o = orders.latest_open(store, retailer["id"])
        if not o:
            return t.say("Cancel ya badalne ke liye koi khula order nahi hai. "
                         "Billing ho chuke order ke liye distributor se baat kijiye.")
        if kind == "cancel":
            orders.cancel_by_retailer(store, o, "cancelled the order")
            return t.say(f"Order {o['id']} (₹{o['total']:,.0f}) cancel kar diya. Stock aur credit wapas ho gaye.")
        return o
    elif kind == "human":
        hid = store.add_handoff(retailer["id"], retailer["name"], text)
        t.say(f"Theek hai, distributor ki team ko bata diya (request {hid}). Woh jaldi aapko call karenge.")


class Ctx:
    """Everything one message needs, so each state handler has the same small signature."""

    def __init__(self, store, rid, text, retailer, interpret):
        text = lang.button_back(text)
        self.store, self.rid, self.text, self.retailer, self.interpret = store, rid, text, retailer, interpret
        self.n = norm(text)
        self.t = Turn(store, rid)
        self.conv = store.conversation(rid)
        self.cat = store.catalogue()
        self.learned = store.learned(rid)


def on_ask(c):
    q = c.conv.get("q") or {}
    # a whole item said instead of a short answer ("Lifebuoy 10 petti"): treat it as a change to the order
    items = _items_in(c) if len(c.n.split()) > 1 else []
    if q.get("type") in ("qty", "unusual", "partial") and any(x.get("sku") and x.get("qty") for x in items):
        return on_badlo(c)
    asked = set((c.conv["draft"][q["i"]].get("ask") or [])) if q.get("type") == "choose" else set()
    if asked and any(x.get("qty") and not ({x.get("sku")} | set(x.get("ask") or [])) & asked for x in items):
        return on_badlo(c)  # another item said while we asked about this one: change that, then ask again
    answer(c.t, c.conv, c.retailer, c.cat, c.learned, c.text)


def on_confirm(c):
    if YES_RE.search(c.n) and "badl" not in c.n:
        orders.submit(c.store, c.t, c.conv, c.retailer, c.cat)
    elif "badl" in c.n or "change" in c.n:
        c.conv["mode"] = "badlo"
        c.t.say("Kaunsa item badlein? Naya item boliye, ya hatane ke liye 'Surf hatao' boliye.")
    elif NO_RE.search(c.n) and len(c.n.split()) <= 3:
        c.conv["mode"] = "nahi"
        c.t.say("Order badlein ya cancel karein?", buttons=["Badlo", "Cancel"])
    elif _fit_credit(c) or _qty_only(c):
        pass
    elif _items_in(c):  # "Saffola Gold 1 liter 50 chahiye" while confirming: change that item
        on_badlo(c)
    else:
        c.t.say("Haan ya badlo boliye.", buttons=["Haan", "Badlo"])


TO_WORDS = {"tak", "to", "varai", "mattum", "sirf", "bas", "only"}  # "150 tak kam karo" = make it 150


def _to_target(c):
    """ "noottri aimbadhu paakkettaga kuraikkavum" (reduce TO 150): a target, not an amount to take off."""
    raw = [w.strip(".,!?").lower() for w in (c.text or "").split()]
    return bool(set(c.n.split()) & TO_WORDS) or any(w.endswith(("aaga", "aga", "aaka")) for w in raw) or "thaan" in raw


ADD_WORDS = {"extra", "add", "more", "zyada", "jyada", "badhao", "badha", "jodo"}
LESS_WORDS = {"kam", "less", "minus", "ghatao", "ghata"}
REMOVE_RE = re.compile(r"\b(cancel|hata|hatao|hatado|hatana|remove|delete|nikal|nikalo|nikaal|galat|wrong)\b")
ORDINAL = {"pehla": 1, "pehle": 1, "first": 1, "1st": 1, "doosra": 2, "dusra": 2, "second": 2, "2nd": 2,
           "teesra": 3, "tisra": 3, "third": 3, "3rd": 3, "aakhri": -1, "last": -1, "pichli": -1}
_COMMON = {"oil", "tel", "packet", "carton", "dabba", "chahiye", "item", "order", "wala", "wali", "cancel", "hata", "galat"}


def _one_line(c):
    """The line meant when no item is named: the only item in the order, or the one named."""
    draft = c.conv["draft"]
    i = _target(c)
    return i if i is not None else (0 if len(draft) == 1 else None)


def _qty_only(c):
    """A quantity change with no product named: "100 aur add karo", "quantity kam karo", "50 kar do"."""
    plain = re.sub(r"\b\d+(?:\.\d+)?\s*(ml|l|lt|ltr|litre|liter|kg|kilo|g|gm|gram|grams)\b", " ",
                   numbers(re.sub(r"\b(ek|1)\s+(?=(litre|liter|l|kg|kilo)\b)", "1 ", c.n)))  # pack sizes aren't quantities
    words = set(plain.split())
    nums = [int(w) for w in plain.split() if w.isdigit() and int(w) > 0]
    named = [x for x in _items_in(c) if x.get("sku") or x.get("ask")]
    if named or not (nums or words & (ADD_WORDS | LESS_WORDS) or "quantity" in words):
        return False
    i = _one_line(c)
    if i is None:
        c.conv["mode"] = "badlo"
        c.t.say("Kaunsa item badlein? Item ka naam aur quantity boliye, jaise 'Surf 3 packet'.")
        return True
    ln = c.conv["draft"][i]
    if not nums:  # "quantity kam karo" with no number: ask how many
        ln.update(qty=None, qty_ok=False)
    elif _to_target(c):
        ln.update(qty=nums[0], qty_ok=True)
    elif words & ADD_WORDS:
        ln.update(qty=(ln.get("qty") or 0) + nums[0], qty_ok=True)
    elif words & LESS_WORDS:
        left = (ln.get("qty") or 0) - nums[0]
        if left <= 0:
            c.conv["draft"].pop(i)
            c.t.say(f"Theek hai, {c.cat.get(ln['sku'])['name'] if ln.get('sku') else said(ln)} hata diya.")
            if not c.conv["draft"]:
                c.conv.update(mode="idle", draft=None)
                c.t.say("Order mein kuch nahi bacha, isliye order cancel kar diya.")
                return True
        else:
            ln.update(qty=left, qty_ok=True)
    else:
        ln.update(qty=nums[0], qty_ok=True)
    ln["stock_ok"] = False
    ask_next(c.t, c.conv, c.retailer, c.cat)
    return True


def _fit_credit(c):
    """ "Send within my credit limit": lower the last items until the order fits the credit still available."""
    if not re.search(r"\b(limit|credit)|லிமிட்|கிரெடிட்|लिमिट", c.n):  # "limitukkulla", "limit ke andar"
        return False
    total, avail, over = totals(c.conv, c.retailer, c.cat)
    if not over:
        c.t.say("Order pehle se credit limit ke andar hai.")
        ask_next(c.t, c.conv, c.retailer, c.cat)
        return True
    for ln in reversed(c.conv["draft"]):
        if total <= avail:
            break
        if not ln.get("sku"):
            continue
        p = c.cat.get(ln["sku"])
        each = units_of(p, 1, ln["unit"]) * p["price"]
        cut = min(ln["qty"], int(-(-(total - avail) // each)))
        ln.update(qty=ln["qty"] - cut, qty_ok=True)
        total -= cut * each
    c.conv["draft"] = [ln for ln in c.conv["draft"] if not ln.get("sku") or ln["qty"] > 0]
    if not c.conv["draft"]:
        c.conv.update(mode="idle", draft=None)
        c.t.say("Credit limit mein kuch nahi aata. Pehle bakaya bhariye.")
        return True
    c.t.say("Theek hai, credit limit ke andar kar diya.")
    ask_next(c.t, c.conv, c.retailer, c.cat)
    return True


def _items_in(c):
    return [x for x in build_rules(c.text, c.retailer, c.learned, c.cat, c.store.match_threshold())
            if x.get("sku") or (x.get("ask") and len(x.get("phrase", "").split()) <= 3)]  # a long sentence is not an item


def _named(c):
    """A draft line named in the message ("Lifebuoy venda"), or None."""
    i = _target(c)
    return i if i is not None and not any(w in ORDINAL for w in c.n.split()) else None


def _target(c):
    """Which draft line the retailer means: "doosra item", or a word from its name ("Surf wala hatao")."""
    draft, words = c.conv["draft"], c.n.split()
    for w in words:
        if w in ORDINAL:
            k = ORDINAL[w]
            i = k - 1 if k > 0 else len(draft) - 1
            if 0 <= i < len(draft):
                return i
    best, score, tie = None, 0, False
    for i, ln in enumerate(draft):
        names = set(norm(ln.get("said") or ln["phrase"]).split())
        if ln.get("sku"):
            names |= set(norm(c.cat.get(ln["sku"])["name"]).split())
        hit = sum(1 for w in set(words) if len(w) > 2 and w not in _COMMON and w in names)
        if hit > score:
            best, score, tie = i, hit, False
        elif hit and hit == score:
            tie = True
    c.tie = tie  # two items match equally ("Saffola" with Gold and Active in the order): ask which
    return None if tie else best


def remove_item(c):
    """Remove one item by voice or text while the order is still open: "doosra item cancel karo", "Surf hatao"."""
    draft = c.conv["draft"]
    i = _target(c)
    if i is None and getattr(c, "tie", False):
        names = [c.cat.get(ln["sku"])["name"] for ln in draft if ln.get("sku")]
        c.conv["mode"] = "badlo"
        return c.t.say("Kaunsa hatayein? " + " ya ".join(names) + "?", buttons=[f"{n} hatao" for n in names])
    asked = [x for x in _items_in(c) if x.get("sku") or x.get("ask")] if i is None else []
    if i is None and not asked and c.conv["mode"] == "ask" and c.conv.get("q"):
        i = c.conv["q"]["i"]  # "cancel that" while we were asking about an item: that item
    if i is None and not asked and len(draft) == 1 and "order" not in c.n:
        i = 0  # only one item in the order: that one
    if i is None:
        if asked:  # an item that isn't in this order
            names = ", ".join(c.cat.get(ln["sku"])["name"] if ln.get("sku") else said(ln) for ln in draft)
            c.conv["mode"] = "badlo"
            return c.t.say(f"Yeh item order mein nahi hai. Order mein hai: {names}. Kaunsa hatayein?")
        if "order" in c.n:
            c.conv.update(mode="idle", draft=None)
            return c.t.say("Order cancel kar diya.")
        c.conv["mode"] = "badlo"
        return c.t.say("Kaunsa item hatayein? Item ka naam ya number boliye, jaise 'doosra item hatao'.")
    ln = draft[i]
    name = c.cat.get(ln["sku"])["name"] if ln.get("sku") else said(ln)
    plain = re.sub(r"\b\d+(?:\.\d+)?\s*(ml|l|lt|ltr|litre|liter|kg|kilo|g|gm|gram|grams)\b", " ",
                   numbers(re.sub(r"\b(ek)\s+(?=(litre|liter|l|kg|kilo)\b)", "1 ", c.n)))  # pack sizes aren't quantities
    pw = plain.split()  # "50 packet" or "50": take off; "oru porul" (one item) is not a quantity
    take = next((int(w) for k, w in enumerate(pw) if w.isdigit() and (int(w) > 1 or (k + 1 < len(pw) and UNIT_RE.match(pw[k + 1])))), None)
    if take and ln.get("qty") and take < ln["qty"]:  # "50 packet neekkavum" = take 50 off, not the whole item
        ln.update(qty=ln["qty"] - take, qty_ok=True)
        c.t.say(f"Theek hai, {name} se {take} kam kar diya.")
        return ask_next(c.t, c.conv, c.retailer, c.cat)
    draft.pop(i)
    c.t.say(f"Theek hai, {name} hata diya.")
    if not draft:
        c.conv.update(mode="idle", draft=None)
        return c.t.say("Order mein kuch nahi bacha, isliye order cancel kar diya.")
    ask_next(c.t, c.conv, c.retailer, c.cat)


def on_nahi(c):
    if any(w in c.n for w in ("cancel", "rehne", "band", "mat")):
        c.conv.update(mode="idle", draft=None)
        c.t.say("Order cancel kar diya.")
    else:
        c.conv["mode"] = "badlo"
        c.t.say("Kaunsa item badlein?")


def on_badlo(c):
    if c.conv.get("draft") and (_fit_credit(c) or _qty_only(c)):
        return
    new = [x for x in build_rules(c.text, c.retailer, c.learned, c.cat, c.store.match_threshold())
           if (x.get("sku") or x.get("ask") or len(x.get("phrase", "").split()) <= 3)  # a long sentence is not a product name
           and not (x.get("none") and x.get("qty") is None)]  # an unknown name with a quantity goes to the distributor to check
    if not new and YES_RE.search(c.n) and c.conv.get("draft"):  # nothing to change: read the order back
        return ask_next(c.t, c.conv, c.retailer, c.cat)
    if not new:
        return c.t.say("Item ka naam aur quantity boliye, jaise 'Surf 3 packet'.")
    draft, cat = c.conv["draft"], c.cat
    new = _merge_same(new)
    if not new:
        return c.t.say("Item ka naam aur quantity boliye, jaise 'Surf 3 packet'.")
    for x in new:
        same = [k for k, ln in enumerate(draft) if ln.get("sku") and (  # same item, or another pack/variety of the same brand
            ln["sku"] == x.get("sku") or (x.get("sku") and cat.get(ln["sku"])["brand"] == cat.get(x["sku"])["brand"])
            or (x.get("ask") and ln["sku"] in x["ask"]))]
        if same:  # the same item again: a new quantity or pack for it, keeping what wasn't said
            old = draft[same[0]]
            if x.get("ask") and old.get("sku") in x["ask"]:
                x.update(sku=old["sku"], ask=None, conf=old.get("conf", .95), cp=old.get("cp", .95), ck=old.get("ck", .95),
                         src=old.get("src", ""), cat_chk=old.get("cat_chk", ""))  # "Saffola" = the Saffola already in the order
            words = set(c.n.split())
            if _to_target(c) and len(new) == 1:
                pass                                                         # "Saffola 50 thaan" = make it 50
            elif x.get("qty") and old.get("qty") and words & ADD_WORDS:      # "Saffola innum 5" = 5 more
                x["qty"] = old["qty"] + x["qty"]
            elif x.get("qty") and old.get("qty") and words & LESS_WORDS:   # "Saffola 2 kammi" = 2 fewer
                left = old["qty"] - x["qty"]
                if left <= 0:
                    draft.pop(same[0])
                    c.t.say(f"Theek hai, {c.cat.get(old['sku'])['name'] if old.get('sku') else said(old)} hata diya.")
                    continue
                x["qty"] = left
            if x.get("unit") == "pc" and old.get("unit") and old["unit"] != "pc":
                x["unit"] = old["unit"]
            if x.get("qty") is None:
                x["qty"] = old.get("qty")
            else:
                x["qty_ok"] = True  # a quantity the retailer just corrected on purpose: don't ask "sahi hai?" again
            draft[same[0]] = x
        else:
            draft.append(x)
    ask_next(c.t, c.conv, c.retailer, cat)


def on_idle(c):
    conv, cat, retailer = c.conv, c.cat, c.retailer
    if conv.get("submitted") and YES_RE.search(c.n) and len(c.n.split()) <= 3:
        return c.t.say(f"Yeh order pehle hi ban chuka hai: {conv['submitted']}. Wahi order ID wapas diya, duplicate nahi bana.")
    if any(w in c.n for w in ("pichli", "pichhli", "pichle", "last time", "same as last", "pona thadava", "same order")):
        lines = [{"phrase": "(repeat) " + cat.get(s)["name"].lower(), "sku": s, "qty": q, "unit": u, "conf": .96,
                  "cp": .96, "ck": .96, "src": "repeat order", "cat_chk": "Last order, current prices", "eng": "rules"}
                 for s, q, u in retailer["last"] if cat.get(s)]
        c.t.say("Pichla order current prices ke saath load kiya.")
        return start_draft(c.t, conv, retailer, cat, lines, "repeat order")
    if c.interpret:
        lines, engine, raw = c.interpret(c.text, retailer, c.learned, cat)
        said_n = re.sub(r"\d+(?:\.\d+)?\s*(ml|l|lt|ltr|litre|liter|kg|kilo|g|gm|gram|grams)\b", " ", c.n)  # a pack size is not a quantity
        if not re.search(r"\d", said_n) and not any(w in NUM and w != "ek" for w in said_n.split()):
            for ln in lines:  # no number was said: ask "kitna?" instead of the model's guess of 1
                if not ln.get("noise"):
                    ln["qty"] = None
    else:
        lines, engine, raw = build_rules(c.text, retailer, c.learned, cat, c.store.match_threshold()), "rules", None
    conv["raw"] = raw
    if lines and all(not ln.get("sku") and len(ln.get("phrase", "").split()) > 3 for ln in lines):
        lines = []  # a sentence with no product in it is not an order: ask again
    start_draft(c.t, conv, retailer, cat, lines, engine)


HANDLERS = {"ask": on_ask, "confirm": on_confirm, "nahi": on_nahi, "badlo": on_badlo, "idle": on_idle}

# One message at a time per retailer: a second message waits instead of overwriting the first one's state.
# (Single process. With several app instances, route each retailer to one worker via a queue partition.)
_locks, _locks_guard = {}, threading.Lock()


def _retailer_lock(store, rid):
    with _locks_guard:
        return _locks.setdefault((store.did, rid), threading.Lock())


def _set_language(c, raw):
    """Explicit "Tamil mein" / "Hindi" switches the language; otherwise Tamil or Devanagari text is detected."""
    conv, c.lang_switched = c.conv, False
    conv.setdefault("lang", c.retailer.get("lang", "hinglish"))
    asked = next((k for k, rx in LANG_RE.items() if rx.search(raw.lower())), None)
    if asked and len(c.n.split()) <= 4:
        conv.update(lang=asked, lang_set=True)
        c.lang_switched = True
    elif not conv.get("lang_set") and (seen := lang.detect(raw)) and seen != conv["lang"]:
        conv["lang"] = seen
    c.store.save_conversation(conv)  # replies in this turn use the new language


def set_language(store, rid, lg):
    conv = store.conversation(rid)
    conv.update(lang=lg, lang_set=True)
    store.save_conversation(conv)


def _open_for_edit(c, o):
    """Load a placed (unbilled) order as a draft; it is replaced when the new version is sent."""
    lines = [{k: ln[k] for k in ("phrase", "sku", "qty", "unit") if k in ln} | {"cp": 1, "ck": 1, "conf": 1, "eng": "rules",
              "src": f"from order {o['id']}", "cat_chk": "Placed order, current prices"}
             for ln in o["lines"] if ln.get("sku") and not ln.get("removed") and not ln.get("free")]
    c.conv.update(draft=lines, key=uuid.uuid4().hex[:12], submitted=None, engine="edit", replaces=o["id"], mode="badlo")
    c.t.say(f"Order {o['id']} khol diya. Naya order bhejte hi {o['id']} cancel ho jayega. "
            f"Kaunsa item badlein? Naya item boliye, jaise 'Surf 3 packet'.", buttons=["Haan"])


def _drop_gone(conv, cat):
    """Lines (or choices) whose product was removed from the catalogue while the order was open become unmatched.
    Returns what the retailer said for each line that lost its product."""
    gone = []
    for ln in conv.get("draft") or []:
        if ln.get("ask"):
            left = [s for s in ln["ask"] if cat.get(s)]
            if left != ln["ask"]:
                ln["ask"] = left
                if not left:
                    ln.pop("ask")
                    ln.update(sku=None, none=True)
                    gone.append(said(ln))
                elif ln.get("sku") and not cat.get(ln["sku"]):
                    ln["sku"] = left[0]
        elif ln.get("sku") and not cat.get(ln["sku"]):
            ln.update(sku=None, none=True, conf=.2, cp=.2, ck=.2, src="product removed from catalogue",
                      cat_chk="No catalogue match")
            gone.append(said(ln))
    return gone


def handle(store, rid, text, voice=False, interpret=None):
    """Process one retailer message and return the bot's replies."""
    text = (text or "").strip()
    retailer = store.retailer(rid)
    if not text or not retailer:
        return []
    with _retailer_lock(store, rid):
        store.add_message(rid, "retailer", text, {"voice": voice})
        c = Ctx(store, rid, text, store.retailer(rid), interpret)
        _set_language(c, text)
        mode, sub = c.conv["mode"], c.conv.get("sub")
        sub_answer = sub and (mode == "idle" or "badal do" in c.n or "hata do" in c.n)
        kind = "lang" if c.lang_switched else intent(c.n)
        gone = _drop_gone(c.conv, c.cat) if mode in ("ask", "confirm") and not sub_answer else []
        if gone:  # a product left the catalogue while this order was open: say so and check the order again
            c.t.say(f"{', '.join(gone)} ab catalogue mein nahi hai, isliye order mein nahi jaayega. Baaki order dekh lijiye.")
            ask_next(c.t, c.conv, c.retailer, c.cat)
        elif sub_answer and ("hata" in c.n or NO_RE.search(c.n)):
            orders.resolve_substitution(store, c.t, c.conv, yes=False)
        elif sub_answer and YES_RE.search(c.n):
            orders.resolve_substitution(store, c.t, c.conv, yes=True)
        elif mode in ("ask", "confirm", "badlo", "nahi") and c.conv.get("draft") and (
                (REMOVE_RE.search(c.n) and not (mode == "nahi" and len(c.n.split()) <= 2))
                or (NO_RE.search(c.n) and not any(ch.isdigit() for ch in c.n) and _named(c) is not None)):  # "Lifebuoy venda"
            remove_item(c)
        elif mode in ("confirm", "badlo") and c.conv.get("draft") and _fit_credit(c):
            pass  # "credit limit ke andar bhejo": checked before the balance question it sounds like
        elif kind == "lang":
            c.t.say(f"Theek hai, ab se {lang.LANGS[c.conv['lang']]} mein baat karenge.")
        elif kind in ("cancel", "edit") and mode != "idle":
            HANDLERS.get(mode, on_idle)(c)
        elif kind == "edit":
            o = reply_intent(store, c.t, kind, c.retailer, text)
            if o:
                _open_for_edit(c, o)
        elif kind:
            reply_intent(store, c.t, kind, c.retailer, text)
            if mode != "idle":
                c.t.say("Aapka order abhi poora nahi hua hai. Pichle sawaal ka jawab dijiye, ya naya order boliye.")
        else:
            HANDLERS.get(mode, on_idle)(c)
        store.save_conversation(c.conv)
        return c.t.out
