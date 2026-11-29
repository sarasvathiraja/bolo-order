"""Bring a distributor's own product list in from CSV or Excel.

Columns (header row, any order, case-insensitive):
  sku, name, price, stock               required
  category, brand, pack_rank, per_carton, aliases   optional
Aliases are the names retailers actually say, separated by "|" (e.g. "laal sabun|lal sabun").
Rows are matched by SKU: new SKUs are added, existing ones updated. Nothing is deleted.
"""
import csv
import io
import re

REQUIRED = ("sku", "name", "price", "stock")
HEADERS = ("sku", "name", "category", "brand", "pack_rank", "per_carton", "price", "stock", "aliases")
MAX_ROWS = 5000
SAMPLE = [
    ("LB125", "Lifebuoy 125 g", "soap", "lifebuoy", 1, 72, 30, 4000, "laal sabun|lal sabun|lifebuoy"),
    ("NB1L", "Nandini Toned Milk 1 L", "dairy", "nandini", 1, 12, 54, 300, "nandini|nandini milk|haal"),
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
    if x < 0:
        raise ValueError(f"{field} cannot be negative")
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
    }


def parse(data: bytes, filename: str):
    """Returns (products, errors). Each error is {"row": n, "reason": "..."}; good rows are still imported."""
    head, body = _rows(data, filename)
    products, errors, seen = [], [], set()
    for n, r in enumerate(body, start=2):
        rec = {h: (r[i].strip() if i < len(r) else "") for i, h in enumerate(head)}
        try:
            p = normalize(rec)
            if p["sku"] in seen:
                raise ValueError(f"SKU {p['sku']} appears twice")
            products.append(p)
            seen.add(p["sku"])
        except ValueError as e:
            errors.append({"row": n, "reason": str(e)})
    return products, errors
