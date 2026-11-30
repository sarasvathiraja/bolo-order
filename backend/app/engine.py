"""Order understanding rules.

Everything here is deterministic. The AI model (when a key is set) may
propose candidates, but this module decides what exists, what is valid
and what must be asked. With no key, the rule-based parser below does
the interpretation too, so the product always works.
"""
import re

from .lang import original_phrase, to_hinglish

NUM = {"ek": 1, "do": 2, "teen": 3, "char": 4, "chaar": 4, "paanch": 5, "panch": 5, "chhe": 6,
       "saat": 7, "aath": 8, "nau": 9, "das": 10, "barah": 12, "pandrah": 15, "bees": 20, "tees": 30, "chalis": 40, "pachas": 50, "sau": 100,
       "dosau": 200, "teensau": 300, "charsau": 400, "paanchsau": 500, "hazaar": 1000}
UNIT_RE = re.compile(r"^(carton|cartons|peti|petti|dabba|dabbe|dibba|dibbe|packet|packets|pkt|darjan|dozen|piece|pieces|pc|bottle|bottles|kilo|kg)$")
FILLERS = {
    "extra", "add", "more", "zyada", "jyada", "kam", "less", "minus",  # "add more" / "less" words in an edit
    "hata", "hatao", "cancel", "remove", "idhil", "adhu", "idhu", "enakku", "vendum", "venum", "andha", "intha",
    "bhai", "bhaiya", "ji", "woh", "vo", "wo", "wala", "wale", "wali", "ke", "ka", "ki", "bhej", "bhejna",
    "dena", "de", "please", "aur", "and", "chahiye", "order", "mujhe", "hume", "hamein", "bhi", "sir",
    "kar", "karo", "kardo", "karna", "karein", "kijiye", "quantity", "qty", "use", "isko", "usko",
}
GENERIC = {"tel": "oil", "oil": "oil", "sabun": "soap", "soap": "soap", "powder": "detergent",
           "biscuit": "biscuit", "chai": "tea", "patti": "tea", "atta": "atta", "noodles": "noodles"}
YES_RE = re.compile(r"\b(haan|haa|ha|han|ok|okay|theek|thik|sahi|yes|bhej do)\b")
NO_RE = re.compile(r"\b(nahi|nahin|na|no|mat)\b")
CONFIDENCE_BAR = 0.8  # default; each distributor can set its own match_threshold (60-95%) in Setup
THRESHOLD_RANGE = (60, 95)


def norm(s: str) -> str:
    s = s.lower().replace("-", " ")
    s = re.sub(r"[^a-z0-9ऀ-ॿ\u0B80-\u0BFF\[\]\s]", " ", s)
    return to_hinglish(re.sub(r"\s+", " ", s).strip())


def strip_fillers(s: str) -> str:
    return " ".join(w for w in norm(s).split() if w not in FILLERS and w != "do")


def unit_name(u: str) -> str:
    if u.startswith("cart"):
        return "carton"
    if u.startswith("pet"):
        return "peti"
    if re.match(r"^d[ai]bb", u):
        return "dabba"
    if u in ("darjan", "dozen"):
        return "darjan"
    if u in ("packet", "packets", "pkt"):
        return "packet"
    return "pc"


def units_of(p: dict, qty: float, unit: str) -> float:
    """Convert a spoken quantity into the SKU's base unit (single packs)."""
    if unit in ("carton", "peti"):
        return qty * p["per_carton"]
    if unit == "darjan":
        return qty * 12
    return qty


def lev(a: str, b: str) -> int:
    d = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(b) + 1):
            cur = d[j]
            d[j] = min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
            prev = cur
    return d[len(b)]


class Catalogue:
    def __init__(self, products: list[dict]):
        self.items = {p["sku"]: {**p, "al": [strip_fillers(a) for a in p["aliases"]]} for p in products}

    def get(self, sku):
        return self.items.get(sku)

    def all(self):
        return list(self.items.values())


# A pack size the retailer names, e.g. "1 litre", "5 L", "500 ml", "10 kg" (only when another number gives the quantity).
PACK_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(ml|l|lt|ltr|litre|liter|litres|liters|kg|kilo|g|gm|gram|grams)\b", re.I)
_PACK_UNIT = {"ml": "ml", "kg": "kg", "kilo": "kg", "g": "g", "gm": "g", "gram": "g", "grams": "g"}


def pack_of(text: str):
    """("1", "l") from "Saffola 1 litre", or None."""
    m = PACK_RE.search(text or "")
    if not m:
        return None
    n = m.group(1).rstrip("0").rstrip(".") if "." in m.group(1) else m.group(1)
    return n, _PACK_UNIT.get(m.group(2).lower(), "l")


def by_pack(cands: list, pack) -> list:
    """Keep the products whose name carries the pack size the retailer said; all of them if none match."""
    if not pack:
        return cands
    hit = [p for p in cands if pack_of(p["name"]) == pack]
    return hit or cands


def parse_segment(seg: str):
    if re.search(r"\[shor|\.\.\.|\?\?\?", seg):
        m = re.search(r"(\d+)\s*([a-z]+)", seg, re.I)
        return {"noise": True, "qty": int(m.group(1)) if m else None,
                "unit": unit_name(m.group(2).lower()) if m else "pc", "phrase": "(unclear)"}
    if re.search(r"(^|\s)-\s*\d", seg):  # "-5 carton" is not a real quantity: ask again
        seg = re.sub(r"-\s*\d+", " ", seg)
    pack = None
    m = PACK_RE.search(seg)
    if m and re.search(r"\d", seg[:m.start()] + seg[m.end():]):  # "Saffola 1 litre 30 carton": 1 litre is the pack
        pack = pack_of(m.group(0))
        seg = seg[:m.start()] + " " + seg[m.end():]
    words = norm(seg).split()
    qty = unit = size = None
    rest = []
    sizes = {"bada", "bade", "badi", "big", "chhota", "chhote", "chhoti", "chota", "chote", "small"}
    for i, w in enumerate(words):
        # the unit after a number word, skipping size words: "do bade packet" = 2 big packets
        nxt = next((x for x in words[i + 1:] if x not in sizes), "")
        if w.isdigit() and qty is None:
            qty = int(w) or None  # "0 carton" is treated as missing, so the retailer is asked
        elif w in NUM and qty is None and (UNIT_RE.match(nxt) or (
                w != "do" and rest and all(x in FILLERS or x == "do" for x in words[i + 1:]))):
            qty = NUM[w]  # "do bade packet", or a number word at the end: "Saffola moonu (anuppunga)"
        elif UNIT_RE.match(w) and not unit:
            unit = unit_name(w)
        elif w in ("bada", "bade", "badi", "big"):
            size = "big"
        elif w in ("chhota", "chhote", "chhoti", "chota", "chote", "small"):
            size = "small"
        elif w not in FILLERS and w != "do":
            rest.append(w)
    phrase = " ".join(rest)
    if not phrase and qty is None:
        return None
    return {"phrase": phrase, "qty": qty, "unit": unit or "pc", "size": size, "pack": pack}


def _ask_brands(cands, retailer, kind_src, cp):
    hist = [x[0] for x in retailer["last"]]
    cands = sorted(cands, key=lambda p: (p["sku"] not in hist, -p["stock"]))
    opts = []
    for p in cands:
        if not any(o["brand"] == p["brand"] for o in opts):
            opts.append(p)
    return {"ask": [p["sku"] for p in opts[:2]], "kind": "brand", "conf": min(cp, .5), "cp": min(cp, .5),
            "ck": .5, "src": kind_src, "cat_chk": "Several valid products: ask the retailer"}


def match_rules(line: dict, retailer: dict, learned: list, cat: Catalogue) -> dict:
    ph = line["phrase"]
    hit = next((a for a in learned if a["retailer_id"] == retailer["id"] and a["phrase"] == ph), None)
    if hit:
        return {"sku": hit["sku"], "conf": .97, "src": "learned alias", "cat_chk": "Matched by approved alias"}
    c = [p for p in cat.all() if any(f" {a} " in f" {ph} " for a in p["al"])]
    if c:  # the most specific words win: "saffola active" beats plain "saffola"
        best = {p["sku"]: max(len(a) for a in p["al"] if f" {a} " in f" {ph} ") for p in c}
        top = max(best.values())
        c = [p for p in c if best[p["sku"]] == top]
    c = by_pack(c, line.get("pack"))
    fuzzy = False
    if not c:
        c = [p for p in cat.all() if any(len(x) > 3 and any(len(y) > 3 and lev(x, y) <= 1
                                                              for y in p["brand"].split()) for x in ph.split())]
        fuzzy = bool(c)
    generic = False
    if not c:
        g = next((GENERIC[w] for w in ph.split() if w in GENERIC), None)
        if g and len(ph.split()) <= 2:
            c = [p for p in cat.all() if p["cat"] == g and "mustard" not in p["brand"]]
            generic = True
    if not c:
        return {"none": True, "conf": .2, "src": "not in catalogue", "cat_chk": "No catalogue match"}
    if len({p["brand"] for p in c}) > 1:
        return _ask_brands(c, retailer, "generic word" if generic else "ambiguous", .5)
    conf = .82 if fuzzy else .93
    src = "fuzzy match" if fuzzy else "catalogue alias"
    if len(c) > 1:
        c = sorted(c, key=lambda p: p["rank"])
        if line.get("size"):
            p = c[-1] if line["size"] == "big" else c[0]
            return {"sku": p["sku"], "conf": conf if fuzzy else .9, "src": src,
                    "cat_chk": f"Pack chosen by rule ({line['size']})"}
        return {"ask": [p["sku"] for p in c], "kind": "pack", "conf": .55, "cp": .9, "ck": .55,
                "src": "pack unclear", "cat_chk": "Pack not certain: ask the retailer"}
    return {"sku": c[0]["sku"], "conf": conf, "src": src, "cat_chk": "Matched in catalogue"}


def _glue_pack(seg: str) -> str:
    """ "Saffola 1 litre 30 carton" -> "Saffola 1l 30 carton", so the pack size isn't read as a second item."""
    m = PACK_RE.search(seg)
    if not m or not re.search(r"\d", seg[:m.start()] + seg[m.end():]):
        return seg
    n, u = pack_of(m.group(0))
    return seg[:m.start()] + f" {n}{u} " + seg[m.end():]


def split_items(seg: str) -> list:
    """Split "Lifebuoy 5 carton Surf 2 packet" (no comma or "aur") into one piece per item."""
    words = seg.split()
    qty_at = [i for i, w in enumerate(words) if w.isdigit() or (w in NUM and i + 1 < len(words) and UNIT_RE.match(words[i + 1]))]
    if len(qty_at) < 2 or "[" in seg:
        return [seg]
    product_first = any(w not in FILLERS for w in words[:qty_at[0]])
    out, start = [], 0
    for k, q in enumerate(qty_at[1:], 1):
        prev = qty_at[k - 1]
        cut = q
        if product_first:  # "<product> <qty> <unit>": the next item starts right after the unit
            unit_at = next((j for j in range(prev + 1, min(prev + 3, q)) if UNIT_RE.match(words[j])), prev)  # "2 bade packet"
            cut = unit_at + 1
        out.append(" ".join(words[start:cut]))
        start = cut
    out.append(" ".join(words[start:]))
    return [x for x in out if x.strip()]


def numbers(text: str) -> str:
    """Number words to digits ("pachas" -> 50), except "do", which is also "give" ("bhej do");
    then "100 50" -> 150 and "20 5" -> 25, as said in Tamil ("nootri aimbadhu", "iruvathu anju")."""
    text = re.sub(r"\b(" + "|".join(k for k in NUM if k != "do") + r")\b", lambda m: str(NUM[m.group(1).lower()]), text, flags=re.I)
    # "5 100" (paanch sau) = 500, "2 1000" = 2000
    text = re.sub(r"\b(\d)\s+(100|1000)\b", lambda m: str(int(m.group(1)) * int(m.group(2))), text)
    text = re.sub(r"\bdo\s+(100|1000)\b", lambda m: str(2 * int(m.group(1))), text)

    def merge(m):
        a, b = int(m.group(1)), int(m.group(2))
        ok = (a % 100 == 0 and b < 100) or (a % 10 == 0 and a < 100 and b < 10)
        return str(a + b) if a > b and ok else m.group(0)
    return re.sub(r"\b(\d+)\s+(\d+)\b", merge, text)


def build_rules(text: str, retailer: dict, learned: list, cat: Catalogue, bar: float = CONFIDENCE_BAR) -> list:
    """Rules reading of an order. A match below the distributor's confidence bar is asked ("X matlab Y?"),
    as the AI path does, instead of failing quietly at submit."""
    out = []
    original = re.sub(r"([,.!?])", r" \1 ", text)
    text = to_hinglish(original)  # Tamil "matrum" -> "aur" before splitting
    # a pack size in number words is a pack size: "ek liter" -> "1 liter", "paanch kilo" -> "5 kilo"
    text = re.sub(r"\b(" + "|".join(NUM) + r")\s+(?=(ml|l|lt|ltr|litre|liter|litres|liters|kg|kilo|g|gm|gram|grams)\b)",
                  lambda m: f"{NUM[m.group(1).lower()]} ", text, flags=re.I)
    units = r"(carton|cartons|peti|petti|dabba|dabbe|packet|packets|pkt|dozen|darjan|piece|pieces|bottle|bottles)"
    text = re.sub(r"\bdo\s+(?=(bade|badi|chhote|chhoti)?\s*" + units + r"\b)", "2 ", text, flags=re.I)  # "do packet" = 2
    text = numbers(text)
    segs = [p for seg in re.split(r",|\baur\b|\band\b", text, flags=re.I) for p in split_items(_glue_pack(seg))]
    for seg in segs:
        line = parse_segment(seg)
        if not line:
            continue
        if not line.get("noise"):
            line.update(match_rules(line, retailer, learned, cat))
            line.setdefault("cp", line["conf"])
            line.setdefault("ck", line["conf"])
            if is_resolved(line) and min(line["cp"], line["ck"]) < bar:
                line.update(ask=[line["sku"]], kind="confirm", cat_chk=f"Below {bar:.0%}: confirm with the retailer")
        line["eng"] = "rules"
        if text != original and line.get("phrase"):  # Tamil or Tanglish: keep the retailer's own words for the read-back
            line["said"] = original_phrase(original, line["phrase"])
        out.append(line)
    return out


def _clamp(x):
    try:
        return max(0.0, min(1.0, float(x)))
    except (TypeError, ValueError):
        return 0.0


def validate_ai_items(items, retailer: dict, learned: list, cat: Catalogue, bar: float = CONFIDENCE_BAR) -> list:
    """Turn the model's proposals into order lines. Unknown SKUs are dropped;
    the catalogue and the confidence bar (default 0.8, set per distributor) decide what is accepted or asked."""
    out = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        unit = unit_name(str(it.get("unit") or "pc").lower())
        q = it.get("quantity")
        qty = int(q) if isinstance(q, (int, float)) and q > 0 else None
        raw = [str(s) for s in (it.get("sku_candidates") or [])][:6]
        valid = list(dict.fromkeys(s for s in raw if cat.get(s)))
        invented = [s for s in raw if not cat.get(s)]
        cp, ck = _clamp(it.get("product_confidence")), _clamp(it.get("pack_confidence"))
        ai = {"cands": raw, "cp": cp, "ck": ck, "invented": invented}
        if it.get("unclear"):
            out.append({"noise": True, "qty": qty, "unit": unit, "phrase": "(unclear)", "eng": "ai", "ai": ai})
            continue
        size = it.get("size") if it.get("size") in ("big", "small") else None
        line = {"phrase": strip_fillers(str(it.get("phrase") or "")) or "(unclear)", "qty": qty,
                "unit": unit, "size": size, "eng": "ai", "ai": ai}
        said_pack = pack_of(str(it.get("phrase") or "")) or pack_of(str(it.get("size") or ""))
        if said_pack and len(valid) > 1:  # the retailer named the pack ("5 litre"): keep only that pack
            valid = [p["sku"] for p in by_pack([cat.get(x) for x in valid], said_pack)]
        hit = next((a for a in learned if a["retailer_id"] == retailer["id"] and a["phrase"] == line["phrase"]), None)
        if hit:
            line.update(sku=hit["sku"], conf=.97, cp=.97, ck=.97, src="learned alias", cat_chk="Matched by approved alias")
        elif not valid:
            line.update(none=True, conf=.2, cp=cp, ck=ck, src="not in catalogue",
                        cat_chk="No catalogue match" + ("; unknown SKUs dropped" if invented else ""))
        elif len({cat.get(s)["brand"] for s in valid}) > 1:
            line.update(_ask_brands([cat.get(s) for s in valid], retailer, "AI: several products", cp))
        elif len(valid) > 1:
            c = sorted((cat.get(s) for s in valid), key=lambda p: p["rank"])
            if size:
                p = c[-1] if size == "big" else c[0]
                line.update(sku=p["sku"], conf=.9, cp=max(cp, .85), ck=.9, src="AI + size rule",
                            cat_chk=f"Pack chosen by rule ({size} -> {p['name']})")
            else:
                line.update(ask=[p["sku"] for p in c], kind="pack", conf=.55, cp=cp, ck=min(ck, .55),
                            src="AI: pack unclear", cat_chk="Pack not certain: ask the retailer")
        elif cp >= bar and ck >= bar:
            line.update(sku=valid[0], conf=min(cp, ck), cp=cp, ck=ck, src="AI model", cat_chk="Matched in catalogue")
        else:
            line.update(ask=valid, kind="confirm", conf=min(cp, ck), cp=cp, ck=ck, src="AI: low confidence",
                        cat_chk=f"Below {bar:.0%}: confirm with the retailer")
        out.append(line)
    return out


def is_resolved(line: dict) -> bool:
    return bool(line.get("sku")) and not line.get("unknown") and not line.get("none") and not line.get("ask")


def line_ok(line: dict, bar: float = CONFIDENCE_BAR) -> bool:
    return is_resolved(line) and line.get("cp", line.get("conf", 0)) >= bar \
        and line.get("ck", line.get("conf", 0)) >= bar


def shortlist(text: str, retailer: dict, learned: list, cat: Catalogue, k: int = 20) -> list:
    """Pick the k most relevant products for the AI prompt instead of sending the whole catalogue.
    Signals: alias/brand words in the text, fuzzy brand match, generic category words, this retailer's
    approved phrases and last order. Keeps prompts small and accurate as the catalogue grows."""
    words = [w for w in strip_fillers(text).split() if not w.isdigit()]
    txt = " " + " ".join(words) + " "
    cats = {GENERIC[w] for w in words if w in GENERIC}
    hist = {x[0] for x in retailer.get("last", [])}
    approved = {a["sku"] for a in learned if f" {a['phrase']} " in txt or a["phrase"] in txt}
    scored = []
    for p in cat.all():
        score = 0
        if p["sku"] in approved:
            score += 10
        if any(f" {a} " in txt for a in p["al"]):
            score += 6
        if any(len(w) > 3 and any(len(b) > 3 and lev(w, b) <= 1 for b in p["brand"].split()) for w in words):
            score += 4
        if p["cat"] in cats:
            score += 3
        if any(len(w) > 3 and w in a.split() for a in p["al"] for w in words):
            score += 2  # shares a word with an alias, e.g. "gulabi tikki" ~ "gulabi sabun"
        if p["sku"] in hist:
            score += 1
        if score:
            scored.append((score, p["sku"]))
    picked = [sku for _, sku in sorted(scored, key=lambda x: (-x[0], x[1]))][:k]
    return [cat.get(s) for s in picked] or [p for p in cat.all() if p["sku"] in hist]
