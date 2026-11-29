"""Staff accounts (owner only): list, details, add, edit name or role, reset password, turn off or on.
Passwords are stored only as salted hashes. Every change goes to the activity log, naming who made it."""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import staff
from ..deps import OWNER, store
from ..security import ROLE_NAME

router = APIRouter(prefix="/api/staff")


class StaffIn(BaseModel):
    username: str = Field(min_length=3, max_length=32)
    name: str = Field(min_length=1, max_length=60)
    role: str = Field(pattern="^(sales|staff|manager|owner)$")
    password: str = Field(min_length=8, max_length=200)


class ActiveIn(BaseModel):
    active: bool


class EditIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    role: str | None = Field(default=None, pattern="^(sales|staff|manager|owner)$")


class PasswordIn(BaseModel):
    password: str = Field(min_length=1, max_length=200)


def _run(fn, *args):
    try:
        return fn(*args)
    except LookupError as e:
        raise HTTPException(404, str(e)) from e
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.get("")
def list_staff(_: dict = OWNER):
    return [staff.public(u) for u in store().list_staff()]


@router.get("/{username}")
def staff_details(username: str, _: dict = OWNER):
    """One person: account, role, what the role allows, and what they changed recently (from the activity log)."""
    u = store().staff_user(username)
    if not u:
        raise HTTPException(404, "No such staff account.")
    s = store()
    about = [{**a, "at": a["at"].isoformat()} for a in s.activity(ref=f"staff:{u['username']}", limit=20)]
    did = [{**a, "at": a["at"].isoformat()} for a in s.activity(username=u["username"], limit=20)]
    return {**staff.public(u), "history": about, "activity": did}


@router.post("")
def add_staff(body: StaffIn, user: dict = OWNER):
    out = _run(staff.create, store(), body.username, body.name, body.role, body.password)
    store().log_activity("staff", f"Added {out['name']} ({out['username']}) as {ROLE_NAME[out['role']]}", user, f"staff:{out['username']}")
    return out


@router.patch("/{username}")
def edit_staff(username: str, body: EditIn, user: dict = OWNER):
    """Change name or role. Takes effect on that person's next request; the last active owner keeps the owner role."""
    out = _run(staff.update, store(), user, username, body.name, body.role)
    b, a = out["before"], out["after"]
    notes = ([f"name {b['name']} → {a['name']}"] if a["name"] != b["name"] else []) + \
            ([f"role {ROLE_NAME[b['role']]} → {ROLE_NAME[a['role']]}"] if a["role"] != b["role"] else [])
    if notes:
        store().log_activity("staff", f"Edited {a['name']} ({out['username']}): " + "; ".join(notes), user, f"staff:{out['username']}")
    return staff.public(store().staff_user(out["username"]))


@router.post("/{username}/password")
def reset_password(username: str, body: PasswordIn, user: dict = OWNER):
    out = _run(staff.reset_password, store(), username, body.password)
    store().log_activity("staff", f"Reset the password of {out['name']} ({out['username']})", user, f"staff:{out['username']}")
    return {"ok": True}


@router.post("/{username}/active")
def set_active(username: str, body: ActiveIn, user: dict = OWNER):
    out = _run(staff.set_active, store(), user, username, body.active)
    store().log_activity("staff", f"{'Turned on' if body.active else 'Turned off'} {out['name']} ({out['username']})", user,
                         f"staff:{out['username']}")
    return {"username": out["username"], "active": out["active"]}
