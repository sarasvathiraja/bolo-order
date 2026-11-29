"""Named staff accounts and roles: hashing, passes, who can do what, and the audit trail naming who did it."""
import base64
import json

import pytest
from fastapi.testclient import TestClient

from app import main, security, staff


@pytest.fixture()
def client(fresh_store, monkeypatch):
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")  # login required
    staff.ensure_demo_staff(fresh_store)
    return TestClient(main.app)


def login(c, user, pw=staff.DEMO_PASSWORD):
    r = c.post("/api/login", json={"username": user, "password": pw})
    assert r.status_code == 200, r.text
    return {"X-Operator-Token": r.json()["token"]}


def over_credit_order(c):
    c.post("/api/chat", json={"retailer_id": "r2", "text": "Lifebuoy 5 carton"})
    c.post("/api/chat", json={"retailer_id": "r2", "text": "haan"})
    return c.get("/api/orders", headers=login(c, "asha")).json()[0]


def test_passwords_are_salted_hashes_never_stored_plain(fresh_store):
    h1, h2 = security.hash_password("same-password"), security.hash_password("same-password")
    assert h1 != h2 and h1.startswith("pbkdf2$") and "same-password" not in h1
    assert security.check_password("same-password", h1) and not security.check_password("other", h1)
    staff.ensure_demo_staff(fresh_store)
    assert "demo1234" not in json.dumps(fresh_store.db.staff.find_one({"username": "asha"}), default=str)
    assert all("pw" not in u for u in fresh_store.list_staff())


def test_login_names_the_person_and_role_and_the_pass_cannot_be_edited(client):
    r = client.post("/api/login", json={"username": "Vikram", "password": staff.DEMO_PASSWORD}).json()
    assert r["user"] == {"username": "vikram", "name": "Vikram", "role": "manager"}
    me = client.get("/api/me", headers={"X-Operator-Token": r["token"]}).json()
    assert me["name"] == "Vikram" and me["role"] == "manager"
    exp, payload, sig = r["token"].split(".")
    claims = json.loads(base64.urlsafe_b64decode(payload + "=="))
    claims["r"] = "owner"  # try to promote yourself
    forged = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    assert client.get("/api/staff", headers={"X-Operator-Token": f"{exp}.{forged}.{sig}"}).status_code == 401


def test_wrong_username_or_password_gives_one_message(client):
    a = client.post("/api/login", json={"username": "asha", "password": "wrong-pass"})
    b = client.post("/api/login", json={"username": "nobody", "password": "wrong-pass"})
    assert a.status_code == b.status_code == 401 and a.json() == b.json()


def test_operator_password_creates_the_first_owner(client):
    h = login(client, "owner", "Owner-pass-1")
    assert client.get("/api/me", headers=h).json()["role"] == "owner"
    assert client.post("/api/login", json={"password": "Owner-pass-1"}).status_code == 200  # username defaults to owner


def test_staff_cannot_approve_a_credit_override_but_a_manager_can_and_is_named(client):
    o = over_credit_order(client)
    assert o["over_credit"]
    r = client.post(f"/api/orders/{o['id']}/approve", headers=login(client, "ravi"))
    assert r.status_code == 403 and "manager" in r.json()["detail"]
    assert client.post(f"/api/orders/{o['id']}/approve", headers=login(client, "vikram")).status_code == 200
    audit = client.get(f"/api/orders/{o['id']}", headers=login(client, "asha")).json()["audit"]
    signed = [a for a in audit if a.get("by") == "Vikram (manager)"]
    assert len(signed) >= 2 and any("approved" in a["event"].lower() for a in signed)  # every step of his action
    assert "by" not in audit[0]  # the retailer's own "haan" is not signed by staff


def test_role_rules_for_money_and_settings(client):
    ravi, vikram, asha = login(client, "ravi"), login(client, "vikram"), login(client, "asha")
    assert client.post("/api/retailers/r1/payment", json={"amount": 100}, headers=ravi).status_code == 403
    assert client.post("/api/retailers/r1/payment", json={"amount": 100}, headers=vikram).status_code == 200
    assert client.post("/api/settings/upi", json={"upi_id": "shop@okaxis"}, headers=vikram).status_code == 403
    assert client.post("/api/settings/upi", json={"upi_id": "shop@okaxis"}, headers=asha).status_code == 200
    assert client.post("/api/policy", json={"policy": "review"}, headers=vikram).status_code == 403
    assert client.get("/api/staff", headers=vikram).status_code == 403
    assert client.get("/api/orders", headers=ravi).status_code == 200  # everyone can see orders
    assert client.get("/api/agents/reorder", headers=ravi).status_code == 200


def test_owner_adds_and_turns_off_staff_and_old_passes_stop_working(client):
    asha = login(client, "asha")
    bad = client.post("/api/staff", json={"username": "meena", "name": "Meena", "role": "staff", "password": "short"}, headers=asha)
    assert bad.status_code == 422  # password too short
    r = client.post("/api/staff", json={"username": "meena", "name": "Meena", "role": "staff", "password": "Meena-pass-1"}, headers=asha)
    assert r.status_code == 200 and "password" not in r.json()
    assert client.post("/api/staff", json={"username": "meena", "name": "M", "role": "staff", "password": "Meena-pass-2"},
                       headers=asha).status_code == 400  # taken
    meena = login(client, "meena", "Meena-pass-1")
    assert client.get("/api/orders", headers=meena).status_code == 200
    assert client.post("/api/staff/meena/active", json={"active": False}, headers=asha).status_code == 200
    assert client.get("/api/orders", headers=meena).status_code == 401  # turned off: the pass stops working at once
    assert client.post("/api/staff/asha/active", json={"active": False}, headers=asha).status_code == 400  # not yourself


def test_demo_accounts_are_refused_outside_demo_mode(client, monkeypatch):
    token = login(client, "asha")
    monkeypatch.setattr(main.settings, "demo_mode", False)
    assert client.post("/api/login", json={"username": "asha", "password": staff.DEMO_PASSWORD}).status_code == 401
    assert client.get("/api/orders", headers=token).status_code == 401
    assert client.get("/api/me", headers=login(client, "owner", "Owner-pass-1")).json()["demo_accounts"] == []


def test_open_demo_desk_acts_as_the_demo_owner(fresh_store):
    c = TestClient(main.app)
    me = c.get("/api/me").json()
    assert me["role"] == "owner" and me["name"] == "Demo owner" and me["demo_password"] == staff.DEMO_PASSWORD
