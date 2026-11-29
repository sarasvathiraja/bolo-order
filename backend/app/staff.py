"""Named staff accounts: login, the first owner, demo accounts, and adding, editing or turning off staff.
There is always at least one active owner: the last one can't be turned off or given a lower role."""
import re

from fastapi import HTTPException

from .config import settings
from .security import PERMS, ROLE_NAME, ROLE_NOTE, ROLES, check_password, hash_password, issue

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
    """OPERATOR_PASSWORD creates the first owner account ("owner") if it is missing. It is also the recovery path:
    when the setting itself changes, the next sign-in gives "owner" the new password, the owner role and switches
    it back on. A password reset or turn-off done in Setup is kept while the setting stays the same."""
    if not settings.operator_password:
        return
    user, marker = store.staff_user("owner"), store.owner_env_marker()
    if not user:
        store.add_staff("owner", "Owner", "owner", hash_password(settings.operator_password))
    elif marker is None:  # a database from before the marker: note the setting as already applied, change nothing
        pass
    elif check_password(settings.operator_password, marker):
        return
    else:
        store.set_staff("owner", pw=hash_password(settings.operator_password), active=True, role="owner")
    store.set_owner_env_marker(hash_password(settings.operator_password))


def login(store, username: str, password: str) -> dict:
    ensure_owner(store)
    username = (username or "owner").strip().lower()
    user = store.staff_user(username)
    ok = check_password(password, user["pw"] if user else _DUMMY)
    if not user or not ok or not user.get("active", True) or (user.get("demo") and not settings.demo_mode):
        raise HTTPException(401, "Wrong username or password.")
    return issue(user)


def password_problem(password: str, username: str) -> str | None:
    """A plain reason the password is too weak, or None."""
    if len(password) < 8:
        return "Password: at least 8 characters."
    if password.isalpha() or password.isdigit():
        return "Password: mix letters with numbers or symbols (not only letters or only numbers)."
    if password.lower() == (username or "").lower():
        return "Password can't be the same as the username."
    return None


def create(store, username: str, name: str, role: str, password: str, demo: bool = False) -> dict:
    username = username.strip().lower()
    if not _USERNAME.match(username):
        raise ValueError("Username: 3-32 letters, numbers, dot, dash or underscore, starting with a letter.")
    if role not in ROLES:
        raise ValueError("Role must be sales, staff, manager or owner.")
    if not name.strip():
        raise ValueError("Name is required.")
    if problem := password_problem(password, username):
        raise ValueError(problem)
    if store.staff_user(username):
        raise ValueError("That username is taken. Try another.")
    if not store.add_staff(username, name.strip()[:60], role, hash_password(password), demo=bool(demo)):
        raise ValueError("That username is taken. Try another.")
    return {"username": username, "name": name.strip()[:60], "role": role, "active": True, "demo": bool(demo)}


def _target(store, username):
    u = store.staff_user(username)
    if not u:
        raise LookupError("No such staff account.")
    return u


def _last_owner(store, u):
    return u["role"] == "owner" and u.get("active", True) and store.active_owners() == [u["username"]]


def set_active(store, me: dict, username: str, active: bool):
    u = _target(store, username)
    if u["username"] == me["username"] and not active:
        raise ValueError("You can't turn off your own account.")
    if not active and _last_owner(store, u):
        raise ValueError(f"{u['name']} is the only active owner. Make someone else an owner first.")
    store.set_staff(u["username"], active=active)
    return {"username": u["username"], "active": active, "name": u["name"]}


def update(store, me: dict, username: str, name: str | None = None, role: str | None = None) -> dict:
    """Change a person's name or role. The new role applies from their very next request."""
    u = _target(store, username)
    fields = {}
    if name is not None:
        if not name.strip():
            raise ValueError("Name is required.")
        fields["name"] = name.strip()[:60]
    if role is not None and role != u["role"]:
        if role not in ROLES:
            raise ValueError("Role must be sales, staff, manager or owner.")
        if u["username"] == me["username"]:
            raise ValueError("You can't change your own role. Ask another owner.")
        if _last_owner(store, u):
            raise ValueError(f"{u['name']} is the only active owner. Make someone else an owner first.")
        fields["role"] = role
    if fields:
        store.set_staff(u["username"], **fields)
    return {"before": {"name": u["name"], "role": u["role"]}, "after": {**{"name": u["name"], "role": u["role"]}, **fields},
            "username": u["username"]}


def reset_password(store, username: str, password: str):
    u = _target(store, username)
    if problem := password_problem(password, u["username"]):
        raise ValueError(problem)
    store.set_staff(u["username"], pw=hash_password(password))
    return {"username": u["username"], "name": u["name"]}


def public(u: dict) -> dict:
    """A staff account as the owner sees it: never the password hash."""
    role = u["role"]
    return {"username": u["username"], "name": u["name"], "role": role, "role_name": ROLE_NAME[role], "can": ROLE_NOTE[role],
            "perms": sorted(PERMS[role]), "active": u.get("active", True), "demo": bool(u.get("demo")),
            "created_at": u["created_at"].isoformat() if hasattr(u.get("created_at"), "isoformat") else u.get("created_at")}
