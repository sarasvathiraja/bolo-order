"""Setup > Staff: password rules, editing, role changes that apply on the next request, turning off,
the last owner kept, details with history, and the activity log. Login is required here (OPERATOR_PASSWORD set)."""
import pytest
from fastapi.testclient import TestClient

from app import main, staff


@pytest.fixture()
def c(fresh_store, monkeypatch):
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")
    staff.ensure_demo_staff(fresh_store)
    return TestClient(main.app)


def login(c, user, pw=staff.DEMO_PASSWORD):
    r = c.post("/api/login", json={"username": user, "password": pw})
    assert r.status_code == 200, r.text
    return {"X-Operator-Token": r.json()["token"]}


def add(c, h, **kw):
    return c.post("/api/staff", json={"username": "priya", "name": "Priya", "role": "staff", "password": "Priya-pass-1", **kw}, headers=h)


@pytest.mark.parametrize("pw,why", [("abcdefgh", "mix"), ("12345678", "mix"), ("priya123", "same as the username")])
def test_weak_passwords_are_refused_with_a_reason(c, pw, why):
    asha = login(c, "asha")
    r = add(c, asha, username="priya123", password=pw) if why.startswith("same") else add(c, asha, password=pw)
    assert r.status_code == 400 and why in r.json()["detail"]


def test_username_must_be_unique_case_insensitively(c):
    asha = login(c, "asha")
    assert add(c, asha).status_code == 200
    r = add(c, asha, username="PRIYA")
    assert r.status_code == 400 and "taken" in r.json()["detail"]


def test_list_shows_role_and_permissions_but_never_the_hash(c):
    rows = c.get("/api/staff", headers=login(c, "asha")).json()
    v = next(u for u in rows if u["username"] == "vikram")
    assert v["role_name"] == "Manager" and "payments" in v["perms"] and "settings" not in v["perms"]
    assert all("pw" not in u for u in rows)


def test_role_change_applies_on_the_next_request(c):
    asha = login(c, "asha")
    ravi = login(c, "ravi")
    assert c.post("/api/retailers/r1/payment", json={"amount": 10}, headers=ravi).status_code == 403
    r = c.patch("/api/staff/ravi", json={"role": "manager", "name": "Ravi Kumar"}, headers=asha)
    assert r.status_code == 200 and r.json()["role"] == "manager" and r.json()["name"] == "Ravi Kumar"
    assert c.post("/api/retailers/r1/payment", json={"amount": 10}, headers=ravi).status_code == 200  # same pass, new role
    c.patch("/api/staff/ravi", json={"role": "sales"}, headers=asha)
    assert c.post("/api/retailers/r1/payment", json={"amount": 10}, headers=ravi).status_code == 403
    d = c.get("/api/staff/ravi", headers=asha).json()
    assert any("role Manager → Sales" in a["text"] for a in d["history"])
    assert c.patch("/api/staff/nobody", json={"role": "sales"}, headers=asha).status_code == 404


def test_deactivated_pass_is_refused_and_sign_in_too(c):
    asha = login(c, "asha")
    meena = login(c, "meena")
    assert c.get("/api/orders", headers=meena).status_code == 200
    assert c.post("/api/staff/meena/active", json={"active": False}, headers=asha).status_code == 200
    assert c.get("/api/orders", headers=meena).status_code == 401
    assert c.post("/api/login", json={"username": "meena", "password": staff.DEMO_PASSWORD}).status_code == 401
    c.post("/api/staff/meena/active", json={"active": True}, headers=asha)
    assert c.get("/api/orders", headers=meena).status_code == 200


def test_with_two_owners_one_can_be_turned_off_but_nobody_changes_their_own_role(c):
    owner = login(c, "owner", "Owner-pass-1")  # the OPERATOR_PASSWORD owner and asha: two owners
    r = c.patch("/api/staff/owner", json={"role": "manager"}, headers=owner)
    assert r.status_code == 400 and "own role" in r.json()["detail"]
    assert c.post("/api/staff/asha/active", json={"active": False}, headers=owner).status_code == 200


def test_last_active_owner_cannot_be_turned_off_or_demoted(fresh_store, monkeypatch):
    # Demo mode without a password: the desk acts as a demo owner that is not a stored account, so asha is the last owner
    monkeypatch.setattr(main.settings, "operator_password", "")
    staff.ensure_demo_staff(fresh_store)
    c = TestClient(main.app)
    r = c.post("/api/staff/asha/active", json={"active": False})
    assert r.status_code == 400 and "only active owner" in r.json()["detail"]
    r = c.patch("/api/staff/asha", json={"role": "manager"})
    assert r.status_code == 400 and "only active owner" in r.json()["detail"]
    assert c.patch("/api/staff/vikram", json={"role": "owner"}).status_code == 200  # a second owner first...
    assert c.patch("/api/staff/asha", json={"role": "manager"}).status_code == 200  # ...then it's allowed
    assert fresh_store.active_owners() == ["vikram"]


def test_last_owner_rule_in_the_domain_layer(fresh_store):
    staff.ensure_demo_staff(fresh_store)
    other = {"username": "zed", "name": "Zed", "role": "owner"}
    with pytest.raises(ValueError, match="only active owner"):
        staff.set_active(fresh_store, other, "asha", False)
    with pytest.raises(ValueError, match="only active owner"):
        staff.update(fresh_store, other, "asha", role="manager")


def test_reset_password_checks_strength_and_old_password_stops(c):
    asha = login(c, "asha")
    assert c.post("/api/staff/ravi/password", json={"password": "short"}, headers=asha).status_code == 400
    assert c.post("/api/staff/ravi/password", json={"password": "New-pass-99"}, headers=asha).status_code == 200
    assert c.post("/api/login", json={"username": "ravi", "password": staff.DEMO_PASSWORD}).status_code == 401
    login(c, "ravi", "New-pass-99")
    texts = [a["text"] for a in c.get("/api/activity", headers=asha).json()]
    assert any("Reset the password of Ravi" in t for t in texts) and not any("New-pass-99" in t for t in texts)


def test_staff_management_is_owner_only(c):
    vikram = login(c, "vikram")
    assert c.get("/api/staff/ravi", headers=vikram).status_code == 403
    assert c.patch("/api/staff/ravi", json={"role": "owner"}, headers=vikram).status_code == 403
    assert c.post("/api/staff/ravi/password", json={"password": "New-pass-99"}, headers=vikram).status_code == 403
    assert c.get("/api/activity", headers=vikram).status_code == 403
