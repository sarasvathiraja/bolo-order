"""Distributor order desk: review, approve, substitute, export; insights and settings."""
from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from .. import orders
from ..config import settings
from ..deps import DESK, MANAGER, OPERATOR, OWNER, bad_request, store
from ..observability import metrics as ops_metrics
from ..security import PERMS

router = APIRouter(prefix="/api", dependencies=OPERATOR)


class LineIn(BaseModel):
    sku: str | None = None


class ApproveIn(BaseModel):
    reason: str | None = Field(default=None, max_length=200)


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
def metrics():
    return orders.metrics(store(), settings)


@router.post("/policy", dependencies=[OWNER])
def policy(body: PolicyIn):
    if body.policy not in ("auto", "review"):
        raise HTTPException(400, "policy must be auto or review")
    store().set_policy(body.policy)
    return store().distributor()


@router.get("/ops")
def ops():
    """Request counts, 5xx errors, latency percentiles per route, AI fallback counters."""
    return ops_metrics.snapshot()


@router.post("/demo/reset", dependencies=[OWNER])
def demo_reset():
    if not settings.demo_mode:
        raise HTTPException(403, "Demo reset is turned off (DEMO_MODE=false).")
    store().reset()
    return {"ok": True}
