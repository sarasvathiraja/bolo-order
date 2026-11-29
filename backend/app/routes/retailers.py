"""Distributor side, per retailer: dues and payments, UPI, WhatsApp messages."""
import io
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from .. import money, orders
from ..deps import MANAGER, OPERATOR, OWNER, STAFF, bad_request, store
from ..store import Overpayment

UPI_RE = r"^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$"

router = APIRouter(prefix="/api", dependencies=OPERATOR)


class UpiIn(BaseModel):
    upi_id: str = Field(pattern=UPI_RE)


class PaymentIn(BaseModel):
    amount: float = Field(gt=0, le=10_000_000)
    mode: Literal["upi", "cash", "cheque", "bank"] = "cash"
    reference: str | None = Field(default=None, max_length=60)
    paid_on: str | None = Field(default=None, max_length=10)  # YYYY-MM-DD, default today (IST); never in the future
    notes: str | None = Field(default=None, max_length=200)
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=64)  # one per opened form: no double records


@router.get("/retailers/dues")
def dues():
    """What each retailer owes and has open, for collecting payments."""
    return [{k: r.get(k) for k in ("id", "name", "outstanding", "limit", "open", "lang")}
            for r in (store().retailer(x["id"]) for x in store().retailers())]


@router.post("/retailers/{rid}/payment")
def payment(rid: str, body: PaymentIn, user: dict = MANAGER):
    """Record dues received (UPI, cash, cheque or bank transfer). It gets an ID (PAY-0001), is marked
    "Recorded manually" (nothing checks it with a bank) and the retailer gets a receipt in their language.
    The same idempotency key twice records one payment."""
    try:
        return money.record(store(), rid, body.amount, user, body.mode, body.reference, body.paid_on, body.notes,
                            body.idempotency_key)
    except LookupError as e:
        raise HTTPException(404, str(e)) from e
    except Overpayment as e:
        raise HTTPException(422, str(e)) from e
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


class ReminderIn(BaseModel):
    kind: Literal["collections", "reorder", "order_update"]
    text: str | None = Field(default=None, max_length=1000)  # accepted for older clients, never posted: see reminder_sent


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
    """Logged when someone opens a drafted WhatsApp reminder, so the shop's history shows it.
    Only the reminder the server drafted is shown in the shop's chat; text from the browser is ignored.
    Sales staff can send reminders only to their own shops."""
    r = store().retailer(rid)
    if not r:
        raise HTTPException(404, "No such shop.")
    if user["role"] == "sales" and _salesperson(r) != user["username"]:
        raise HTTPException(403, f"This is not one of your shops. You are signed in as {user['name']} ({user['role']}).")
    text = _drafted(rid, body.kind)
    bad_request(money.log_reminder, store(), rid, body.kind, f'{user["name"]} ({user["role"]})', text, status=404)
    # The web chat stands in for the shop's WhatsApp, so the shop sees the reminder there too.
    if text:
        orders.notify(store(), rid, text)
    return {"ok": True, "shown_in_chat": bool(text), "text": text}


def _salesperson(r):
    from .. import agents
    return r.get("salesperson") or agents._SEED.get(r["id"], {}).get("salesperson")


def _drafted(rid, kind):
    """The reminder the agents drafted for this shop, in its language."""
    from .. import agents
    rows = agents.collections_due(store()) if kind == "collections" else \
        agents.reorder_due(store()) + agents.reorder_soon(store()) if kind == "reorder" else []
    return next((r.get("text") for r in rows if r.get("id") == rid), None)


@router.get("/payments")
def payment_history(hours: int | None = Query(default=None, ge=1, le=24 * 366), shop: str | None = Query(default=None, max_length=40),
                    date_from: str | None = Query(default=None, alias="from", pattern=r"^\d{4}-\d{2}-\d{2}$"),
                    date_to: str | None = Query(default=None, alias="to", pattern=r"^\d{4}-\d{2}-\d{2}$"),
                    status: str | None = Query(default=None, max_length=40)):
    """Payments received, newest first; hours=24 for the last day; shop, from/to (date paid) and status filter."""
    return money.payments(store(), hours=hours, rid=shop, date_from=date_from, date_to=date_to, status=status, limit=500)


@router.get("/payments/{pid}")
def payment_receipt(pid: str):
    """One payment, as a receipt (with a WhatsApp link to resend it)."""
    try:
        return money.payment(store(), pid)
    except LookupError as e:
        raise HTTPException(404, str(e)) from e


@router.post("/retailers/{rid}/nudge")
def nudge(rid: str):
    """Reorder reminder, returned as a free WhatsApp click-to-chat link."""
    return bad_request(orders.nudge, store(), rid, status=404)


@router.get("/retailers/{rid}/whatsapp")
def whatsapp_latest(rid: str):
    """Latest update for this retailer as a free WhatsApp click-to-chat link."""
    return bad_request(orders.latest_update, store(), rid, status=404)


@router.get("/settings/upi")
def get_upi():
    d = store().distributor()
    return {"upi_id": d.get("upi_id"), "name": d["name"], "demo": (d.get("upi_id") or "").endswith("@demo")}


@router.get("/settings/upi-qr")
def upi_qr_preview(upi_id: str = Query(pattern=UPI_RE, max_length=330)):
    """Preview of the QR shops scan (no amount) for a UPI ID, saved or not. Making it proves nothing about the account."""
    import segno
    name = store().distributor()["name"]
    link = f"upi://pay?pa={quote(upi_id)}&pn={quote(name)}&cu=INR"
    buf = io.BytesIO()
    segno.make(link, error="m").save(buf, kind="svg", scale=4, border=2)
    return {"upi_id": upi_id, "link": link, "svg": buf.getvalue().decode()}


@router.post("/settings/upi")
def set_upi(body: UpiIn, user: dict = OWNER):
    s = store()
    old = s.distributor().get("upi_id")
    s.set_upi(body.upi_id)
    if old != body.upi_id:
        s.log_activity("config", f"UPI ID changed from {old or 'none'} to {body.upi_id}", user)
    return {"upi_id": body.upi_id, "demo": body.upi_id.endswith("@demo")}
