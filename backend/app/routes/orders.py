"""Distributor order desk: review, approve, substitute, export; insights and settings."""
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from .. import insights, orders
from . import diagnostics
from ..config import settings
from ..deps import DESK, MANAGER, OPERATOR, OWNER, bad_request, store
from ..observability import metrics as ops_metrics
from ..security import PERMS

router = APIRouter(prefix="/api", dependencies=OPERATOR)


class LineIn(BaseModel):
    sku: str | None = None


class ApproveIn(BaseModel):
    reason: str | None = Field(default=None, max_length=200)


class QtyIn(BaseModel):
    qty: int = Field(ge=1, le=orders.MAX_QTY)


class FlagIn(BaseModel):
    flag: bool = True
    note: str = Field(default="", max_length=200)


class PolicyIn(BaseModel):
    policy: str


def _order(oid):
    o = store().order(oid)
    if not o:
        raise HTTPException(404, "Order not found")
    return o


@router.get("/orders")
def list_orders():
    return store().orders()


@router.get("/orders/{oid}")
def get_order(oid: str):
    return _order(oid)


def _as(user, oid, fn, *args):
    """Run an order action; every audit entry it adds names who did it."""
    since = store().audit_len(oid)
    result = bad_request(fn, store(), oid, *args)
    store().sign_audit(oid, user, since)
    return result


@router.post("/orders/{oid}/lines/{i}/approve")
def approve_line(oid: str, i: int, body: LineIn, user: dict = DESK):
    return _as(user, oid, orders.approve_line, i, body.sku)


@router.get("/orders/{oid}/lines/{i}/substitutes")
def line_substitutes(oid: str, i: int):
    o, cat = _order(oid), store().catalogue()
    if i >= len(o["lines"]) or not o["lines"][i].get("sku"):
        raise HTTPException(404, "Line not found")
    ln, old = o["lines"][i], cat.get(o["lines"][i]["sku"])
    return [cat.get(s) | {"al": None, "price_diff": orders.price_diff(old, cat.get(s), ln) if old else None}
            for s in orders.substitutes(cat, ln)][:8]


@router.post("/orders/{oid}/lines/{i}/substitute")
def substitute(oid: str, i: int, body: LineIn, user: dict = DESK):
    return _as(user, oid, orders.request_substitution, i, body.sku)


@router.post("/orders/{oid}/call")
def call(oid: str, user: dict = DESK):
    return {"handoff": _as(user, oid, orders.call_retailer)}


@router.post("/orders/{oid}/approve")
def approve(oid: str, body: ApproveIn | None = None, user: dict = DESK):
    """Any staff member can approve; an order over the retailer's credit limit needs a manager (credit override)."""
    if _order(oid).get("over_credit") and "override" not in PERMS[user["role"]]:
        raise HTTPException(403, "Over the credit limit: a manager must approve this override. "
                                 f"You are signed in as {user['name']} ({user['role']}).")
    reason = (body.reason or "").strip() if body else ""
    return _as(user, oid, _approve_with_reason, reason)


def _approve_with_reason(s, oid, reason):
    """Approve, then record the override reason (if any) so it is signed with the approval."""
    result = orders.approve_order(s, oid)
    if reason:
        s.add_audit(oid, f'Override reason: "{reason}"')
    return result


@router.post("/orders/{oid}/reject")
def reject(oid: str, user: dict = MANAGER):
    return _as(user, oid, orders.reject_order)


@router.get("/orders/{oid}/export.csv", response_class=PlainTextResponse)
def export(oid: str, user: dict = MANAGER):
    csv = _as(user, oid, orders.export_csv)
    return PlainTextResponse(csv, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{oid}.csv"'})


@router.post("/orders/{oid}/lines/{i}/qty")
def line_qty(oid: str, i: int, body: QtyIn, user: dict = DESK):
    """Change an item's quantity before billing; total, credit and stock are checked again."""
    _order(oid)
    _as(user, oid, orders.edit_quantity, i, body.qty)
    return _order(oid)  # signed with who did it


@router.post("/orders/{oid}/lines/{i}/remove")
def line_remove(oid: str, i: int, user: dict = DESK):
    _order(oid)
    _as(user, oid, orders.remove_line, i)
    return _order(oid)  # signed with who did it


@router.post("/orders/{oid}/lines/{i}/flag")
def line_flag(oid: str, i: int, body: FlagIn, user: dict = DESK):
    """Flag an item for a second look (a ready order goes back to Needs review), or clear the flag."""
    _order(oid)
    _as(user, oid, orders.flag_line, i, body.flag, body.note)
    return _order(oid)  # signed with who did it


@router.post("/orders/{oid}/lines/{i}/change")
def line_change(oid: str, i: int, body: LineIn, user: dict = DESK):
    """Change the matched product; on a ready order it goes back to Needs review to be approved again."""
    _order(oid)
    _as(user, oid, orders.change_product, i, body.sku)
    return _order(oid)  # signed with who did it


@router.post("/orders/{oid}/whatsapp")
def order_whatsapp(oid: str, user: dict = DESK):
    """The latest update about this order as a WhatsApp click-to-chat link; noted in the order history."""
    _order(oid)
    return _as(user, oid, orders.whatsapp_for_order)


@router.get("/orders/{oid}/transcript")
def order_transcript(oid: str):
    """The chat messages that led to this order. Voice notes are kept only as their text."""
    _order(oid)
    return bad_request(orders.transcript, store(), oid)


@router.get("/handoffs")
def handoffs():
    return store().handoffs()


@router.post("/handoffs/{hid}/resolve", dependencies=[DESK])
def resolve_handoff(hid: str):
    if not store().resolve_handoff(hid):
        raise HTTPException(404, "Request not found")
    return {"ok": True}


@router.get("/aliases")
def aliases():
    return store().learned()


@router.get("/metrics")
def metrics(days: int | None = Query(None, ge=1, le=366)):
    return orders.metrics(insights.scoped(store(), days), settings)


@router.post("/policy")
def policy(body: PolicyIn, user: dict = OWNER):
    """Older address for Setup → order mode; the change is written to the activity log the same way."""
    if body.policy not in ("auto", "review"):
        raise HTTPException(400, "policy must be auto or review")
    diagnostics.set_policy(diagnostics.PolicyIn(policy=body.policy), user)
    return store().distributor()


@router.get("/ops")
def ops():
    """Request counts, 5xx errors, latency percentiles per route, AI fallback counters."""
    return ops_metrics.snapshot()


@router.post("/demo/reset")
def demo_reset(user: dict = OWNER):
    """Older address for Setup → reset demo data (logged in the activity log)."""
    return diagnostics.reset_demo(user)
