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
    bad = client.post("/api/staff", json={"username": "priya", "name": "Priya", "role": "staff", "password": "short"}, headers=asha)
    assert bad.status_code == 422  # password too short
    r = client.post("/api/staff", json={"username": "priya", "name": "Priya", "role": "staff", "password": "Priya-pass-1"}, headers=asha)
    assert r.status_code == 200 and "password" not in r.json()
    assert client.post("/api/staff", json={"username": "priya", "name": "M", "role": "staff", "password": "Priya-pass-2"},
                       headers=asha).status_code == 400  # taken
    priya = login(client, "priya", "Priya-pass-1")
    assert client.get("/api/orders", headers=priya).status_code == 200
    assert client.post("/api/staff/priya/active", json={"active": False}, headers=asha).status_code == 200
    assert client.get("/api/orders", headers=priya).status_code == 401  # turned off: the pass stops working at once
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


def test_each_role_gets_its_own_today_screen_tabs_and_permissions(client):
    h = {u: login(client, u) for u in ("asha", "vikram", "ravi", "meena")}
    homes = {u: client.get("/api/home", headers=h[u]).json() for u in h}
    assert [k["label"] for k in homes["asha"]["kpis"]][:2] == ["Orders today", "Waiting for a decision"]
    assert homes["vikram"]["sections"][0]["title"] == "Needs your decision"
    assert homes["ravi"]["sections"][0]["title"] == "My queue"
    assert homes["meena"]["sections"][0]["title"] == "Shops to visit or call today"
    meena_shops = {i["title"] for s in homes["meena"]["sections"] for i in s["items"]}
    assert meena_shops and meena_shops <= {"Ramesh Kirana Store", "Gupta General Store", "Devi Stores", "Murugan Stores"}
    me = {u: client.get("/api/me", headers=h[u]).json() for u in h}
    assert me["asha"]["tabs"] == ["today", "orders", "agents", "insights", "setup"] and me["asha"]["perms"]["settings"]
    assert me["vikram"]["perms"]["override"] and not me["vikram"]["perms"]["settings"] and "setup" not in me["vikram"]["tabs"]
    assert me["ravi"]["perms"]["match"] and not me["ravi"]["perms"]["override"]
    assert me["meena"]["perms"] == {p: p == "remind" for p in me["meena"]["perms"]} and me["meena"]["role_name"] == "Sales"


def test_sales_can_look_and_remind_but_not_change_orders(client):
    o = over_credit_order(client)
    meena = login(client, "meena")
    assert client.get("/api/orders", headers=meena).status_code == 200
    assert client.get("/api/agents/reorder", headers=meena).status_code == 200
    assert client.post(f"/api/orders/{o['id']}/approve", headers=meena).status_code == 403
    assert client.post(f"/api/orders/{o['id']}/lines/0/approve", json={"sku": "LB125"}, headers=meena).status_code == 403
    assert client.post(f"/api/orders/{o['id']}/call", headers=meena).status_code == 403
    assert client.post("/api/retailers/r1/payment", json={"amount": 100}, headers=meena).status_code == 403


def test_manager_today_lists_the_override_with_the_numbers(client):
    o = over_credit_order(client)
    vikram = client.get("/api/home", headers=login(client, "vikram")).json()
    item = vikram["sections"][0]["items"][0]
    assert item["title"] == "Gupta General Store" and item["subtitle"].startswith(o["id"])
    assert item["chips"][0] == {"text": "Over by ₹7,300", "tone": "bad"} and item["lines"][0] == "₹10,800 order · ₹3,500 credit left"
    assert item["actions"][0] == {"kind": "open_order", "order_id": o["id"], "label": "Open order"}


def test_override_reason_is_recorded_and_signed(client):
    o = over_credit_order(client)
    vikram = login(client, "vikram")
    r = client.post(f"/api/orders/{o['id']}/approve", json={"reason": "Pays on time, festival stock"}, headers=vikram)
    assert r.status_code == 200
    audit = client.get(f"/api/orders/{o['id']}", headers=vikram).json()["audit"]
    reason = [a for a in audit if a["event"].startswith("Override reason")]
    assert reason and "festival stock" in reason[0]["event"] and reason[0]["by"] == "Vikram (manager)"
    assert client.post(f"/api/orders/{o['id']}/approve", json={"reason": "x" * 201}, headers=vikram).status_code == 422


def test_approve_without_a_body_still_works(client):
    client.post("/api/chat", json={"retailer_id": "r1", "text": "Lifebuoy 2 carton"})
    client.post("/api/chat", json={"retailer_id": "r1", "text": "haan"})
    asha = login(client, "asha")
    client.post("/api/policy", json={"policy": "review"}, headers=asha)
    client.post("/api/chat", json={"retailer_id": "r3", "text": "Lifebuoy 1 carton"})
    client.post("/api/chat", json={"retailer_id": "r3", "text": "haan"})
    oid = next(o["id"] for o in client.get("/api/orders", headers=asha).json() if o["status"] == "Needs review")
    assert client.post(f"/api/orders/{oid}/approve", headers=asha).status_code == 200


def test_shops_payments_reminders_and_today_links():
    from app import main
    from fastapi.testclient import TestClient
    main.store().reset()
    c = TestClient(main.app)
    shops = c.get("/api/shops").json()
    assert shops[0]["credit_used_pct"] >= shops[-1]["credit_used_pct"]  # riskiest first
    assert c.post("/api/retailers/r2/payment", json={"amount": 5000}).status_code == 200
    assert c.post("/api/shops/r2/reminders", json={"kind": "collections"}).status_code == 200
    assert c.post("/api/shops/r2/reminders", json={"kind": "spam"}).status_code == 422
    assert c.post("/api/shops/nope/reminders", json={"kind": "reorder"}).status_code == 404
    p = c.get("/api/shops/r2").json()
    assert p["owner_name"] and p["payments"][0]["amount"] == 5000 and p["payments"][0]["by"]
    assert p["reminders"][0]["kind"] == "collections" and p["overdue"] == 14500 - 5000  # payment clears overdue first
    assert c.get("/api/shops/nope").status_code == 404
    assert c.get("/api/payments?hours=24").json()[0]["shop"] == "Gupta General Store"
    home = c.get("/api/home").json()
    assert [k["link"] for k in home["kpis"]] == ["orders?when=today", "orders?show=action", "money/dues",
                                                  "money/payments?hours=24", "money/risk"]
    assert home["more"]["collections"]["collected_24h"] == 5000 and home["more"]["agents"]["reminders_24h"] == 1
    assert all("retailer_id" in it for s in home["sections"] for it in s["items"])


def test_turned_off_account_pass_does_not_become_demo_owner():
    from app import main
    from fastapi.testclient import TestClient
    main.store().reset()
    c = TestClient(main.app)
    from app import staff as st
    st.ensure_demo_staff(main.store())
    tok = c.post("/api/login", json={"username": "ravi", "password": "demo1234"}).json()["token"]
    assert c.get("/api/me", headers={"X-Operator-Token": tok}).json()["username"] == "ravi"
    main.store().set_staff("ravi", active=False)
    assert c.get("/api/me", headers={"X-Operator-Token": tok}).status_code == 401
    assert c.get("/api/me").json()["username"] == "demo"  # no pass: still the open demo desk


def test_sent_reminder_appears_in_the_shops_chat():
    from app import main
    from fastapi.testclient import TestClient
    main.store().reset()
    c = TestClient(main.app)
    assert c.post("/api/shops/r2/reminders", json={"kind": "collections"}).json()["shown_in_chat"] is True
    msgs = c.get("/api/chat/r2").json()["messages"]
    assert "36,500" in msgs[-1]["text"]  # the drafted payment reminder, now in Gupta's chat
    c.post("/api/shops/r6/reminders", json={"kind": "collections", "text": "Test reminder"})
    last = c.get("/api/chat/r6").json()["messages"][-1]["text"]
    assert last != "Test reminder" and "8,000" in last  # text from the browser is ignored: the drafted reminder is shown
