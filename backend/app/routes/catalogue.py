"""The distributor's product list: view, template, import from CSV or Excel."""
import logging
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from fastapi.responses import PlainTextResponse

from .. import catalogue_import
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


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    price: float = Field(ge=0, le=10_000_000)
    stock: int = Field(ge=0, le=100_000_000)
    aliases: str = Field(default="", max_length=600)  # words shops say, separated by |
    category: str = Field(default="", max_length=30)
    brand: str = Field(default="", max_length=40)
    pack_rank: int = Field(default=1, ge=1, le=99)
    per_carton: int = Field(default=1, ge=1, le=10_000)


@router.put("/{sku}", dependencies=[OWNER])
def save_product(sku: str, body: ProductIn):
    """Add one product, or edit it if the SKU exists."""
    try:
        p = catalogue_import.normalize({**body.model_dump(), "sku": sku})
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    added, _ = store().upsert_products([p])
    return {"added": bool(added), "product": p}


@router.delete("/{sku}", dependencies=[OWNER])
def remove_product(sku: str):
    """Stop a product being ordered. Past orders keep it; it can be restored."""
    if not store().set_product_active(sku.upper(), False):
        raise HTTPException(404, "No such product.")
    return {"ok": True}


@router.post("/{sku}/restore", dependencies=[OWNER])
def restore_product(sku: str):
    if not store().set_product_active(sku.upper(), True):
        raise HTTPException(404, "No such product.")
    return {"ok": True}


@router.post("/import", dependencies=[OWNER])
async def import_products(file: Annotated[UploadFile, File()]):
    """Adds new SKUs and updates existing ones; bad rows are reported, not imported."""
    data = await file.read(MAX_IMPORT_BYTES + 1)
    if len(data) > MAX_IMPORT_BYTES:
        raise HTTPException(413, "File too large (2 MB max).")
    try:
        products, errors = catalogue_import.parse(data, file.filename or "products.csv")
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:
        log.exception("product import failed")
        raise HTTPException(400, "Could not read the file. Use CSV or .xlsx with a header row.") from e
    added, updated = store().upsert_products(products) if products else (0, 0)
    return {"added": added, "updated": updated, "skipped": errors[:50], "skipped_count": len(errors),
            "total_products": len(store().products())}
