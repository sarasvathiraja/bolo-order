"""Distributor side, per retailer: dues and payments, UPI, WhatsApp messages."""
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from .. import money, orders
from ..deps import MANAGER, OPERATOR, OWNER, STAFF, bad_request, store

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


@router.post("/retailers/{rid}/payment")
def payment(rid: str, body: PaymentIn, user: dict = MANAGER):
    """Record dues received (UPI, cash or cheque); the retailer gets a receipt in their language."""
    by = f'{user["name"]} ({user["role"]})'
    return {"outstanding": bad_request(orders.record_payment, store(), rid, body.amount, by, status=404)["outstanding"]}


class ReminderIn(BaseModel):
    kind: Literal["collections", "reorder", "order_update"]


@router.get("/shops")
def shops():
    """Every shop with its money position, highest credit use first."""
    return money.shops(store())


@router.get("/shops/{rid}")
def shop(rid: str):
    """One shop: profile, credit, dues, orders, payments and reminders sent."""
    return bad_request(money.shop_profile, store(), rid, status=404)


@router.post("/shops/{rid}/reminders")
def reminder_sent(rid: str, body: ReminderIn, user: dict = STAFF):
    """Logged when someone opens a drafted WhatsApp reminder, so the shop's history shows it."""
    bad_request(money.log_reminder, store(), rid, body.kind, f'{user["name"]} ({user["role"]})', status=404)
    return {"ok": True}


@router.get("/payments")
def payment_history(hours: int | None = Query(default=None, ge=1, le=24 * 366)):
    """Payments received, newest first; hours=24 for the last day."""
    return money.payments(store(), hours=hours)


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
