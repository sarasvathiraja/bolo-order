"""Staff accounts (owner only): list, add, turn off or on. Passwords are stored only as salted hashes."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from .. import staff
from ..deps import OWNER, bad_request, store

router = APIRouter(prefix="/api/staff")


class StaffIn(BaseModel):
    username: str = Field(min_length=3, max_length=32)
    name: str = Field(min_length=1, max_length=60)
    role: str = Field(pattern="^(sales|staff|manager|owner)$")
    password: str = Field(min_length=8, max_length=200)


class ActiveIn(BaseModel):
    active: bool


@router.get("")
def list_staff(_: dict = OWNER):
    return store().list_staff()


@router.post("")
def add_staff(body: StaffIn, _: dict = OWNER):
    return bad_request(staff.create, store(), body.username, body.name, body.role, body.password)


@router.post("/{username}/active")
def set_active(username: str, body: ActiveIn, me: dict = OWNER):
    return bad_request(staff.set_active, store(), me, username, body.active)
