"""Setup extras: order rules as enforced, review mode and demo reset with an activity record,
the activity log, and admin diagnostics. Diagnostics and the activity log are for owners only."""
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from .. import diagnostics, staff
from ..config import settings
from ..engine import THRESHOLD_RANGE
from ..deps import OPERATOR, OWNER, store

router = APIRouter(prefix="/api", dependencies=OPERATOR)


class PolicyIn(BaseModel):
    policy: Literal["auto", "review"]


class ThresholdIn(BaseModel):
    """Match confidence bar for product and pack size, in whole percent."""
    percent: int = Field(ge=THRESHOLD_RANGE[0], le=THRESHOLD_RANGE[1])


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


@router.post("/setup/threshold")
def set_threshold(body: ThresholdIn, user: dict = OWNER):
    """Product and pack-size match confidence below which the shop is asked to confirm (applies to new lines)."""
    s = store()
    old = round(s.match_threshold() * 100)
    s.set_match_threshold(body.percent / 100)
    if old != body.percent:
        s.log_activity("config", f"Match confidence threshold changed from {old}% to {body.percent}%", user)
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
