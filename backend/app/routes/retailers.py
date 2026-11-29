"""Distributor side, per retailer: dues and payments, UPI, WhatsApp messages."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from .. import orders
from ..deps import MANAGER, OPERATOR, OWNER, bad_request, store

router = APIRouter(prefix="/api", dependencies=OPERATOR)


class UpiIn(BaseModel):
    upi_id: str = Field(pattern=r"^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$")


class PaymentIn(BaseModel):
    amount: float = Field(gt=0, le=10_000_000)


@router.get("/retailers/dues")
def dues():
    """What each retailer owes and has open, for collecting payments."""
    return [{k: r.get(k) for k in ("id", "name", "outstanding", "limit", "open", "lang")}
            for r in (store().retailer(x["id"]) for x in store().retailers())]


@router.post("/retailers/{rid}/payment", dependencies=[MANAGER])
def payment(rid: str, body: PaymentIn):
    """Record dues received (UPI, cash or cheque); the retailer gets a receipt in their language."""
    return {"outstanding": bad_request(orders.record_payment, store(), rid, body.amount, status=404)["outstanding"]}


@router.post("/retailers/{rid}/nudge")
def nudge(rid: str):
    """Reorder reminder, returned as a free WhatsApp click-to-chat link."""
    return bad_request(orders.nudge, store(), rid, status=404)


@router.get("/retailers/{rid}/whatsapp")
def whatsapp_latest(rid: str):
    """Latest update for this retailer as a free WhatsApp click-to-chat link."""
    return bad_request(orders.latest_update, store(), rid, status=404)


@router.post("/settings/upi", dependencies=[OWNER])
def set_upi(body: UpiIn):
    store().set_upi(body.upi_id)
    return {"upi_id": body.upi_id}
