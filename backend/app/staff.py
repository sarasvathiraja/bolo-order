"""Named staff accounts: login, the first owner, demo accounts, and adding or turning off staff."""
import re

from fastapi import HTTPException

from .config import settings
from .security import ROLES, check_password, hash_password, issue

# Sample accounts so judges can try each role. They exist and work only in DEMO_MODE.
DEMO_PASSWORD = "demo1234"  # noqa: S105 - published sample password; demo accounts are refused outside DEMO_MODE
DEMO_STAFF = [("asha", "Asha (owner)", "owner"), ("vikram", "Vikram (manager)", "manager"), ("ravi", "Ravi (order desk)", "staff"),
              ("meena", "Meena (sales)", "sales")]
_USERNAME = re.compile(r"^[a-z][a-z0-9._-]{2,31}$")
# Checked when the username doesn't exist, so a wrong username takes as long as a wrong password.
_DUMMY = hash_password("not-a-real-password")


def ensure_demo_staff(store):
    for username, name, role in DEMO_STAFF:
        store.add_staff(username, name.split(" (")[0], role, hash_password(DEMO_PASSWORD), demo=True)


def ensure_owner(store):
    """OPERATOR_PASSWORD creates the first owner account ("owner"), and keeps its password in step with the setting."""
    if not settings.operator_password:
        return
    user = store.staff_user("owner")
    if not user:
        store.add_staff("owner", "Owner", "owner", hash_password(settings.operator_password))
    elif not check_password(settings.operator_password, user["pw"]):
        store.set_staff("owner", pw=hash_password(settings.operator_password), active=True)


def login(store, username: str, password: str) -> dict:
    ensure_owner(store)
    username = (username or "owner").strip().lower()
    user = store.staff_user(username)
    ok = check_password(password, user["pw"] if user else _DUMMY)
    if not user or not ok or not user.get("active", True) or (user.get("demo") and not settings.demo_mode):
        raise HTTPException(401, "Wrong username or password.")
    return issue(user)


def create(store, username: str, name: str, role: str, password: str) -> dict:
    username = username.strip().lower()
    if not _USERNAME.match(username):
        raise ValueError("Username: 3-32 letters, numbers, dot, dash or underscore, starting with a letter.")
    if role not in ROLES:
        raise ValueError("Role must be sales, staff, manager or owner.")
    if len(password) < 8:
        raise ValueError("Password: at least 8 characters.")
    if not store.add_staff(username, name.strip()[:60] or username, role, hash_password(password)):
        raise ValueError("That username is taken.")
    return {"username": username, "name": name.strip()[:60] or username, "role": role, "active": True}


def set_active(store, me: dict, username: str, active: bool):
    if username.lower() == me["username"] and not active:
        raise ValueError("You can't turn off your own account.")
    if not store.set_staff(username, active=active):
        raise ValueError("No such staff account.")
    return {"username": username.lower(), "active": active}
