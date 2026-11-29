"""The distributor's product list: view, add, edit, remove, words shops say, template, import from CSV or Excel.
Every change is written to the activity log with the person who made it."""
import logging
import re
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from .. import catalogue_import, lang
from ..deps import OPERATOR, OWNER, store

router = APIRouter(prefix="/api/products")
log = logging.getLogger("bolo")
MAX_IMPORT_BYTES = 2 * 1024 * 1024


@router.get("", dependencies=OPERATOR)
def products():
    return store().products()


@router.get("/template.csv")
def product_template():
    """Sample file with the right columns (no real data)."""
    return PlainTextResponse(catalogue_import.template_csv(), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="bolo-order-products.csv"'})


@router.get("/vocabulary", dependencies=OPERATOR)
def vocabulary():
    """For each product, the words that match it and where each came from:
    - catalogue: entered by the owner (product form or import); the brand word is always one of them
    - learned: saved when staff corrected a line in an order, for that one shop
    AI suggestions are never saved as words, so there is no third kind."""
    s = store()
    shops = {r["id"]: r["name"] for r in s.retailers()}
    learned = {}
    for a in s.learned():
        learned.setdefault(a["sku"], []).append({"phrase": a["phrase"], "retailer_id": a["retailer_id"],
                                                 "shop": shops.get(a["retailer_id"], a["retailer_id"]),
                                                 "by": a.get("approved_by"), "at": a.get("at")})
    return [{"sku": p["sku"], "name": p["name"], "brand": p["brand"], "active": p.get("active", True) is not False,
             "words": [{"word": w, "source": "brand" if w == p["brand"] else "catalogue"} for w in p.get("aliases", [])],
             "learned": learned.get(p["sku"], [])} for p in s.products()]


class LearnedIn(BaseModel):
    retailer_id: str = Field(max_length=40)
    phrase: str = Field(max_length=200)


@router.post("/learned/remove")
def remove_learned(body: LearnedIn, user: dict = OWNER):
    """Forget a word learned from a staff correction (e.g. a wrong correction)."""
    s = store()
    hit = next((a for a in s.learned(body.retailer_id) if a["phrase"] == body.phrase), None)
    if not hit or not s.remove_learned(body.retailer_id, body.phrase):
        raise HTTPException(404, "That learned word is not on file any more.")
    s.log_activity("vocabulary", f'Forgot learned word "{body.phrase}" → {hit["sku"]} for shop {body.retailer_id}', user, hit["sku"])
    return {"ok": True}


def _upload_ok(data):
    if len(data) > MAX_IMPORT_BYTES:
        raise HTTPException(413, "File too large (2 MB max).")


def _read(fn, data, filename, *args):
    try:
        return fn(data, filename or "products.csv", *args)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:
        log.exception("product file could not be read")
        raise HTTPException(400, "Could not read the file. Use CSV or .xlsx with a header row.") from e


@router.post("/import/preview", dependencies=[OWNER])
async def import_preview(file: Annotated[UploadFile, File()]):
    """Dry run of an import: new, changed (field by field) and unchanged products, and rows that can't be used.
    Nothing is saved."""
    data = await file.read(MAX_IMPORT_BYTES + 1)
    _upload_ok(data)
    current = {p["sku"]: p for p in store().products()}
    return _read(catalogue_import.preview, data, file.filename, current)


@router.post("/import")
async def import_products(file: Annotated[UploadFile, File()], user: dict = OWNER):
    """Adds new SKUs and updates existing ones; bad rows are reported, not imported.
    Blank optional cells keep the current value (see catalogue_import.merge)."""
    data = await file.read(MAX_IMPORT_BYTES + 1)
    _upload_ok(data)
    products, errors, filled = _read(catalogue_import.parse_full, data, file.filename)
    s = store()
    current = {p["sku"]: p for p in s.products()}
    merged = [catalogue_import.merge(current.get(p["sku"]), p, filled[p["sku"]]) for p in products]
    changed = [m for m in merged if m["sku"] not in current or catalogue_import.changes(current[m["sku"]], m)]
    added, updated = s.upsert_products(changed) if changed else (0, 0)
    unchanged = len(merged) - len(changed)
    s.log_activity("import", f"Imported {file.filename or 'a file'}: {added} added, {updated} updated, {unchanged} unchanged, "
                             f"{len(errors)} rows skipped", user)
    return {"added": added, "updated": updated, "unchanged": unchanged, "skipped": errors[:50], "skipped_count": len(errors),
            "total_products": len(s.products())}


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    price: float = Field(ge=0, le=10_000_000)
    stock: int = Field(ge=0, le=100_000_000)
    aliases: str = Field(default="", max_length=600)  # words shops say, separated by |
    category: str = Field(default="", max_length=30)
    brand: str = Field(default="", max_length=40)
    pack_rank: int = Field(default=1, ge=1, le=99)
    per_carton: int = Field(default=1, ge=1, le=10_000)
    description: str = Field(default="", max_length=300)
    create: bool = False  # True from the "Add product" form: refuse if the SKU already exists, never overwrite


@router.put("/{sku}")
def save_product(sku: str, body: ProductIn, user: dict = OWNER):
    """Add one product, or edit it if the SKU exists. With create=true (the Add form) an existing SKU is refused."""
    try:
        p = catalogue_import.normalize({**body.model_dump(exclude={"create"}), "sku": sku})
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    s = store()
    old = s.product(p["sku"])
    if body.create and old:
        state = " (it is in Removed products: restore it instead)" if old.get("active") is False else ""
        raise HTTPException(409, f"SKU {p['sku']} is already used by {old['name']}{state}. Use a different SKU or edit that product.")
    if old:
        p["active"] = old.get("active", True)  # editing never brings a removed product back by itself
    added, _ = s.upsert_products([p])
    if added:
        s.log_activity("product", f"Added product {p['name']} ({p['sku']}) at ₹{p['price']:g}, stock {p['stock']}", user, p["sku"])
    else:
        diff = catalogue_import.changes(old, p)
        s.log_activity("product", f"Edited {p['name']} ({p['sku']}): " + (
            "; ".join(f"{c['label']} {_short(c['from'])} → {_short(c['to'])}" for c in diff) or "no changes"), user, p["sku"])
    return {"added": bool(added), "product": s.product(p["sku"])}


def _short(v):
    if isinstance(v, list):
        v = ", ".join(v) or "none"
    elif isinstance(v, float):
        v = f"{v:g}"
    v = str(v) if v != "" else "blank"
    return v if len(v) <= 40 else v[:39] + "…"


def _product_or_404(sku):
    p = store().product(sku.upper())
    if not p:
        raise HTTPException(404, "No such product.")
    return p


@router.get("/{sku}/usage", dependencies=OPERATOR)
def product_usage(sku: str):
    """How many orders mention this product (shown before removing it)."""
    p = _product_or_404(sku)
    total, open_ = store().product_order_counts(p["sku"])
    return {"sku": p["sku"], "orders": total, "open_orders": open_}


@router.delete("/{sku}")
def remove_product(sku: str, user: dict = OWNER):
    """Stop a product being ordered. Past orders keep it; it can be restored.
    Refused while an open order (not yet billed) holds it: billing those orders needs the product."""
    p = _product_or_404(sku)
    total, open_ = store().product_order_counts(p["sku"])
    if open_:
        raise HTTPException(409, f"{open_} open order{'s' if open_ > 1 else ''} still include {p['name']}. "
                                 "Bill, reject or change them first, then remove it.")
    store().set_product_active(p["sku"], False)
    store().log_activity("product", f"Removed {p['name']} ({p['sku']}) from ordering; {total} past orders keep it", user, p["sku"])
    return {"ok": True, "orders": total, "open_orders": open_}


@router.post("/{sku}/restore")
def restore_product(sku: str, user: dict = OWNER):
    p = _product_or_404(sku)
    store().set_product_active(p["sku"], True)
    store().log_activity("product", f"Restored {p['name']} ({p['sku']})", user, p["sku"])
    return {"ok": True}


class WordIn(BaseModel):
    word: str = Field(min_length=1, max_length=60)


def _clean_word(w):
    w = re.sub(r"\s+", " ", w.strip().lower())
    if not w or "|" in w:
        raise HTTPException(400, "Enter a word or short phrase (no | sign).")
    return w


def _word_users(s, word, sku):
    """Other active products that already match this word (the retailer is then asked which one)."""
    return [p["name"] for p in s.products() if p["sku"] != sku and p.get("active", True) is not False and word in p.get("aliases", [])]


def _save_words(user, p, words, note):
    s = store()
    s.set_product_aliases(p["sku"], words)
    s.log_activity("vocabulary", f"{p['name']} ({p['sku']}): {note}", user, p["sku"])
    lang.set_brands([x["brand"] for x in s.products()])
    return s.product(p["sku"])


@router.post("/{sku}/aliases")
def add_word(sku: str, body: WordIn, user: dict = OWNER):
    p, w = _product_or_404(sku), _clean_word(body.word)
    if w in p.get("aliases", []):
        raise HTTPException(409, f'"{w}" is already a word for {p["name"]}.')
    also = _word_users(store(), w, p["sku"])
    prod = _save_words(user, p, [*p.get("aliases", []), w], f'added word "{w}"')
    return {"product": prod, "also_used_by": also}


@router.put("/{sku}/aliases/{word}")
def edit_word(sku: str, word: str, body: WordIn, user: dict = OWNER):
    p, old, w = _product_or_404(sku), word.strip().lower(), _clean_word(body.word)
    words = p.get("aliases", [])
    if old not in words:
        raise HTTPException(404, f'"{old}" is not a word for {p["name"]} any more.')
    if old == p["brand"]:
        raise HTTPException(400, "The brand word always matches this product. Change the brand in Edit instead.")
    if w != old and w in words:
        raise HTTPException(409, f'"{w}" is already a word for {p["name"]}.')
    also = _word_users(store(), w, p["sku"])
    prod = _save_words(user, p, [w if x == old else x for x in words], f'changed word "{old}" to "{w}"')
    return {"product": prod, "also_used_by": also}


@router.delete("/{sku}/aliases/{word}")
def remove_word(sku: str, word: str, user: dict = OWNER):
    p, w = _product_or_404(sku), word.strip().lower()
    if w == p["brand"]:
        raise HTTPException(400, "The brand word always matches this product and can't be removed.")
    if w not in p.get("aliases", []):
        raise HTTPException(404, f'"{w}" is not a word for {p["name"]} any more.')
    return {"product": _save_words(user, p, [x for x in p["aliases"] if x != w], f'removed word "{w}"')}
