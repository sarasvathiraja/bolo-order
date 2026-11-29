"""Orders screen: desk edits to one item, duplicate export refused, WhatsApp update noted, chat transcript."""
import pytest
from fastapi.testclient import TestClient

from app import main, staff


@pytest.fixture()
def client(fresh_store, monkeypatch):
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")  # login required, so roles apply
    staff.ensure_demo_staff(fresh_store)
    return TestClient(main.app)


def login(c, user):
    r = c.post("/api/login", json={"username": user, "password": staff.DEMO_PASSWORD})
    assert r.status_code == 200, r.text
    return {"X-Operator-Token": r.json()["token"]}


def place(c, text, rid="r1"):
    for t in (text, "haan"):
        assert c.post("/api/chat", json={"retailer_id": rid, "text": t}).status_code == 200
    return c.get("/api/orders", headers=login(c, "asha")).json()[0]


def ready_order(c):
    o = place(c, "Lifebuoy 2 carton aur chhota Colgate 2 carton")
    assert o["status"] == "Ready for billing", o
    return o


def test_export_once_then_duplicate_refused(client):
    o, h = ready_order(client), login(client, "vikram")
    first = client.get(f"/api/orders/{o['id']}/export.csv", headers=h)
    assert first.status_code == 200 and "LB125" in first.text
    outstanding = main.store().retailer("r1")["outstanding"]
    again = client.get(f"/api/orders/{o['id']}/export.csv", headers=h)
    assert again.status_code == 400 and "already exported" in again.json()["detail"]
    assert main.store().retailer("r1")["outstanding"] == outstanding  # not billed twice
    o = client.get(f"/api/orders/{o['id']}", headers=h).json()
    assert o["status"] == "Exported to billing"
    assert sum("Exported to billing" in a["event"] for a in o["audit"]) == 1


def test_order_desk_cannot_export(client):
    o = ready_order(client)
    assert client.get(f"/api/orders/{o['id']}/export.csv", headers=login(client, "ravi")).status_code == 403


def test_edit_quantity_recalculates_total_and_is_signed(client):
    o, h = ready_order(client), login(client, "ravi")
    r = client.post(f"/api/orders/{o['id']}/lines/0/qty", json={"qty": 3}, headers=h)
    assert r.status_code == 200, r.text
    n = r.json()
    assert n["lines"][0]["qty"] == 3 and n["total"] == o["total"] + 2160  # one more Lifebuoy carton
    assert n["status"] == "Ready for billing"
    last = n["audit"][-1] if "quantity" in n["audit"][-1]["event"] else next(a for a in n["audit"] if "quantity" in a["event"])
    assert "from 2 to 3" in last["event"] and last["by"] == "Ravi (staff)"


def test_edit_quantity_over_credit_moves_ready_back_to_review(client):
    o, h = ready_order(client), login(client, "ravi")
    n = client.post(f"/api/orders/{o['id']}/lines/0/qty", json={"qty": 500}, headers=h).json()
    assert n["status"] == "Needs review" and n["over_credit"] and any("Moved back" in a["event"] for a in n["audit"])


def test_quantity_must_be_sensible(client):
    o, h = ready_order(client), login(client, "ravi")
    assert client.post(f"/api/orders/{o['id']}/lines/0/qty", json={"qty": 0}, headers=h).status_code == 422
    assert client.post(f"/api/orders/{o['id']}/lines/0/qty", json={"qty": 10000}, headers=h).status_code == 422


def test_remove_item_updates_total_and_keeps_last_item(client):
    o, h = ready_order(client), login(client, "ravi")
    n = client.post(f"/api/orders/{o['id']}/lines/0/remove", headers=h).json()
    assert n["lines"][0]["removed"] and n["total"] == 5280 and n["status"] == "Ready for billing"
    assert "removed from the order" in n["audit"][-1]["event"] and n["audit"][-1]["by"] == "Ravi (staff)"
    last = client.post(f"/api/orders/{o['id']}/lines/1/remove", headers=h)
    assert last.status_code == 400 and "Reject the order" in last.json()["detail"]
    csv = client.get(f"/api/orders/{o['id']}/export.csv", headers=login(client, "vikram")).text
    assert "LB125" not in csv and "CG100" in csv


def test_flag_moves_ready_back_to_review_and_clear(client):
    o, h = ready_order(client), login(client, "ravi")
    n = client.post(f"/api/orders/{o['id']}/lines/1/flag", json={"note": "check pack size"}, headers=h).json()
    assert n["status"] == "Needs review" and n["lines"][1]["flagged"]["note"] == "check pack size"
    assert n["reason"].startswith("Flagged for review")
    n = client.post(f"/api/orders/{o['id']}/lines/1/flag", json={"flag": False}, headers=h).json()
    assert "flagged" not in n["lines"][1] and "flag cleared" in n["audit"][-1]["event"]
    n = client.post(f"/api/orders/{o['id']}/approve", headers=h).json()
    assert n["status"] == "Ready for billing"


def test_change_product_on_ready_order_needs_approval_again(client):
    o, h = ready_order(client), login(client, "ravi")
    n = client.post(f"/api/orders/{o['id']}/lines/0/change", json={"sku": "LX100"}, headers=h).json()
    assert n["lines"][0]["sku"] == "LX100" and n["status"] == "Needs review"
    assert n["total"] != o["total"]
    assert client.post(f"/api/orders/{o['id']}/approve", headers=h).json()["status"] == "Ready for billing"


def test_edits_are_refused_after_export_and_for_sales(client):
    o = ready_order(client)
    oid = o["id"]
    assert client.post(f"/api/orders/{oid}/lines/0/qty", json={"qty": 3}, headers=login(client, "meena")).status_code == 403
    client.get(f"/api/orders/{oid}/export.csv", headers=login(client, "vikram"))
    h = login(client, "ravi")
    for path, body in (("qty", {"qty": 3}), ("remove", None), ("flag", {}), ("change", {"sku": "LX100"})):
        r = client.post(f"/api/orders/{oid}/lines/0/{path}", json=body, headers=h)
        assert r.status_code == 400 and "only while" in r.json()["detail"], path


def test_free_scheme_line_follows_paid_line(client):
    o = place(client, "Lifebuoy 10 carton")  # 10+1 scheme on Lifebuoy cartons
    free = [i for i, ln in enumerate(o["lines"]) if ln.get("free")]
    assert free, o["lines"]
    h = login(client, "asha")
    r = client.post(f"/api/orders/{o['id']}/lines/{free[0]}/qty", json={"qty": 5}, headers=h)
    assert r.status_code == 400 and "Free scheme" in r.json()["detail"]
    n = client.post(f"/api/orders/{o['id']}/lines/0/qty", json={"qty": 20}, headers=h).json()
    assert n["lines"][free[0]]["qty"] == 2
    n = client.post(f"/api/orders/{o['id']}/lines/0/qty", json={"qty": 2}, headers=h).json()
    assert n["lines"][free[0]].get("removed")


def test_whatsapp_update_for_order_is_noted_in_history(client):
    o, h = ready_order(client), login(client, "ravi")
    r = client.post(f"/api/orders/{o['id']}/whatsapp", headers=h).json()
    assert r["link"].startswith("https://wa.me/") and o["id"] in r["text"]
    a = client.get(f"/api/orders/{o['id']}", headers=h).json()["audit"][-1]
    assert a["event"].startswith("WhatsApp update opened") and a["by"] == "Ravi (staff)"


def test_transcript_has_the_chat_for_this_order_only(client):
    first = ready_order(client)
    second = place(client, "Rin 1 carton")
    t1 = client.get(f"/api/orders/{first['id']}/transcript", headers=login(client, "ravi")).json()
    t2 = client.get(f"/api/orders/{second['id']}/transcript", headers=login(client, "ravi")).json()
    said1 = [m["text"] for m in t1["messages"] if m["who"] == "retailer"]
    said2 = [m["text"] for m in t2["messages"] if m["who"] == "retailer"]
    assert said1 == ["Lifebuoy 2 carton aur chhota Colgate 2 carton", "haan"] and said2 == ["Rin 1 carton", "haan"]
    assert t1["recording_kept"] is False
