"""Setup extras: order rules as enforced, review mode and demo reset with an activity record,
the activity log, and admin diagnostics. Diagnostics and the activity log are for owners only."""
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from .. import diagnostics, staff
from ..config import settings
from ..deps import OPERATOR, OWNER, store

router = APIRouter(prefix="/api", dependencies=OPERATOR)


class PolicyIn(BaseModel):
    policy: Literal["auto", "review"]


@router.get("/setup/rules")
def order_rules():
    return diagnostics.rules(store())


@router.post("/setup/policy")
def set_policy(body: PolicyIn, user: dict = OWNER):
    s = store()
    old = s.distributor().get("policy", "auto")
    s.set_policy(body.policy)
    if old != body.policy:
        s.log_activity("config", f"Order mode changed from {diagnostics.MODES[old]['name']} to {diagnostics.MODES[body.policy]['name']}", user)
    return diagnostics.rules(s)


@router.post("/setup/reset")
def reset_demo(user: dict = OWNER):
    """Back to the sample data: orders, chats, shops, dues, payments, products and learned words.
    Staff accounts and the activity log are kept."""
    if not settings.demo_mode:
        raise HTTPException(403, "Demo reset is turned off (DEMO_MODE=false).")
    s = store()
    s.reset()
    staff.ensure_demo_staff(s)
    s.log_activity("config", "Reset demo data to the sample orders, shops, products and payments", user)
    return {"ok": True}


@router.get("/activity")
def activity(kind: str | None = Query(default=None, max_length=20), _: dict = OWNER):
    """Who changed products, settings, staff and payments (orders keep their own history)."""
    return [{**a, "at": a["at"].isoformat()} for a in store().activity(kind=kind, limit=200)]


@router.get("/diagnostics")
def admin_diagnostics(_: dict = OWNER):
    return diagnostics.health(store())
