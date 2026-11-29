"""Bring a distributor's own product list in from CSV or Excel.

Columns (header row, any order, case-insensitive):
  sku, name, price, stock               required
  category, brand, pack_rank, per_carton, aliases, description   optional
Aliases are the names retailers actually say, separated by "|" (e.g. "laal sabun|lal sabun").
Rows are matched by SKU: new SKUs are added, existing ones updated. Nothing is deleted.
For an existing product, an optional column that is missing or a cell left blank keeps the current value,
so a price-only file never wipes categories or words. preview() shows every change before it is made.
"""
import csv
import io
import math
import re

REQUIRED = ("sku", "name", "price", "stock")
HEADERS = ("sku", "name", "category", "brand", "pack_rank", "per_carton", "price", "stock", "aliases", "description")
MAX_ROWS = 5000
LIMITS = {"price": 1e7, "stock": 1e8, "pack_rank": 99, "per_carton": 10_000}  # as the product form (ProductIn)
SAMPLE = [
    ("LB125", "Lifebuoy 125 g", "soap", "lifebuoy", 1, 72, 30, 4000, "laal sabun|lal sabun|lifebuoy", "Red soap, 125 g bar"),
    ("NB1L", "Nandini Toned Milk 1 L", "dairy", "nandini", 1, 12, 54, 300, "nandini|nandini milk|haal", ""),
]


def template_csv() -> str:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(HEADERS)
    w.writerows(SAMPLE)
    return out.getvalue()


def _rows(data: bytes, filename: str):
    if filename.lower().endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        ws = load_workbook(io.BytesIO(data), read_only=True, data_only=True).active
        rows = [["" if c is None else str(c) for c in r] for r in ws.iter_rows(values_only=True)]
    else:
        text = data.decode("utf-8-sig", errors="replace")
        rows = list(csv.reader(io.StringIO(text)))
    rows = [r for r in rows if any(c.strip() for c in r)]
    if not rows:
        raise ValueError("The file is empty.")
    head = [re.sub(r"[^a-z_]", "", h.strip().lower().replace(" ", "_")) for h in rows[0]]
    missing = [h for h in REQUIRED if h not in head]
    if missing:
        raise ValueError(f"Missing column(s): {', '.join(missing)}. Download the template to see the format.")
    if len(rows) - 1 > MAX_ROWS:
        raise ValueError(f"Up to {MAX_ROWS} products per file.")
    return head, rows[1:]


def _num(v, kind, field):
    v = (v or "").strip().replace(",", "").replace("₹", "")
    try:
        x = float(v)
    except ValueError:
        raise ValueError(f"{field} is not a number") from None
    if not math.isfinite(x):
        raise ValueError(f"{field} is not a number")
    if x < 0:
        raise ValueError(f"{field} cannot be negative")
    if x > LIMITS.get(field, 1e8):
        raise ValueError(f"{field} is too large (up to {LIMITS.get(field, 1e8):,.0f})")
    return int(x) if kind is int else round(x, 2)


def normalize(rec: dict) -> dict:
    """One product row (strings) to a clean product; raises ValueError with a plain reason."""
    rec = {k: str(v if v is not None else "").strip() for k, v in rec.items()}
    sku = re.sub(r"\s+", "", rec.get("sku", "")).upper()
    if not re.fullmatch(r"[A-Z0-9_\-]{1,30}", sku):
        raise ValueError("SKU must be letters, numbers, - or _ (up to 30)")
    name = rec.get("name", "")[:80]
    if not name:
        raise ValueError("name is empty")
    brand = (rec.get("brand") or name.split()[0]).lower()[:40]
    aliases = [a.strip().lower()[:60] for a in (rec.get("aliases") or "").split("|") if a.strip()][:20]
    return {
        "sku": sku, "name": name, "cat": (rec.get("category") or "other").lower()[:30], "brand": brand,
        "rank": _num(rec.get("pack_rank") or "1", int, "pack_rank") or 1,
        "per_carton": _num(rec.get("per_carton") or "1", int, "per_carton") or 1,
        "price": _num(rec.get("price", ""), float, "price"), "stock": _num(rec.get("stock", ""), int, "stock"),
        "aliases": list(dict.fromkeys([*aliases, brand])), "active": True,
        "description": rec.get("description", "")[:300],
    }


def parse(data: bytes, filename: str):
    """Returns (products, errors). Each error is {"row": n, "reason": "..."}; good rows are still imported."""
    products, errors, _ = parse_full(data, filename)
    return products, errors


# File column -> product field it fills (optional columns only; required ones are always set)
OPTIONAL = {"category": "cat", "brand": "brand", "pack_rank": "rank", "per_carton": "per_carton", "aliases": "aliases",
            "description": "description"}
COMPARED = ("name", "cat", "brand", "rank", "per_carton", "price", "stock", "aliases", "description", "active")
LABEL = {"name": "Name", "cat": "Category", "brand": "Brand", "rank": "Pack size order", "per_carton": "Units per carton",
         "price": "Price", "stock": "Stock", "aliases": "Words shops say", "description": "Description", "active": "Active"}


def parse_full(data: bytes, filename: str):
    """(products, errors, filled): filled[sku] is the set of optional columns that row actually gave a value for."""
    head, body = _rows(data, filename)
    products, errors, seen, filled = [], [], set(), {}
    for n, r in enumerate(body, start=2):
        rec = {h: (r[i].strip() if i < len(r) else "") for i, h in enumerate(head)}
        try:
            p = normalize(rec)
            if p["sku"] in seen:
                raise ValueError(f"SKU {p['sku']} appears twice")
            products.append(p)
            seen.add(p["sku"])
            filled[p["sku"]] = {c for c in OPTIONAL if rec.get(c)}
        except ValueError as e:
            errors.append({"row": n, "reason": str(e), "sku": re.sub(r"\s+", "", rec.get("sku", "")).upper() or None})
    return products, errors, filled


def merge(existing: dict | None, new: dict, filled: set) -> dict:
    """What to save for one row. New product: the row as is. Existing product: optional fields the row left blank
    (or the file has no column for) keep their current value; the brand word always stays a matching word."""
    if not existing:
        return new
    out = dict(new)
    for col, field in OPTIONAL.items():
        if col not in filled and field in existing:
            out[field] = existing[field]
    base = new["aliases"] if "aliases" in filled else existing.get("aliases", [])
    if "aliases" in filled and "brand" not in filled:  # drop the brand guessed from the name; the real one is added below
        base = [a for a in base if a != new["brand"]]
    out["aliases"] = list(dict.fromkeys([*base, out["brand"]]))
    return out


def changes(existing: dict, merged: dict) -> list:
    """Field-by-field differences, for the import preview."""
    out = []
    for f in COMPARED:
        old, new = existing.get(f, True if f == "active" else ""), merged.get(f)
        if f == "active":
            old = old is not False
        if old != new:
            out.append({"field": f, "label": LABEL[f], "from": old, "to": new})
    return out


def preview(data: bytes, filename: str, current: dict) -> dict:
    """Dry run: what an import of this file would add, change or leave alone. Nothing is saved."""
    products, errors, filled = parse_full(data, filename)
    dup = sorted({e["sku"] for e in errors if "appears twice" in e["reason"] and e.get("sku")})
    rows = []
    for p in products:
        old = current.get(p["sku"])
        m = merge(old, p, filled[p["sku"]])
        if not old:
            rows.append({"sku": p["sku"], "name": p["name"], "status": "new", "changes": [], "price": p["price"], "stock": p["stock"]})
        else:
            ch = changes(old, m)
            rows.append({"sku": p["sku"], "name": p["name"], "status": "update" if ch else "unchanged", "changes": ch,
                         "price": m["price"], "stock": m["stock"], "was_removed": old.get("active") is False})
    count = {k: sum(r["status"] == k for r in rows) for k in ("new", "update", "unchanged")}
    return {"rows": rows, "invalid": errors[:200], "invalid_count": len(errors), "duplicates": dup, "counts": count}
