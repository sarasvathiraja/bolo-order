"""Setup > Payments: UPI settings with QR preview, payment entry with ID, mode, reference, date and notes,
"Recorded manually" (never verified), idempotency, filters, receipts, and Today's collected figure agreeing."""
import datetime as dt

import pytest
from fastapi.testclient import TestClient

from app import main


@pytest.fixture()
def c(fresh_store):
    return TestClient(main.app)


def pay(c, rid="r2", **kw):
    return c.post(f"/api/retailers/{rid}/payment", json={"amount": 5000, "mode": "upi", **kw})


def test_payment_has_id_fields_and_is_never_called_verified(c, fresh_store):
    before = c.get("/api/shops/r2").json()["outstanding"]
    r = pay(c, reference="UTR123456", notes="Paid at the counter", idempotency_key="form-abc-123")
    assert r.status_code == 200, r.text
    p = r.json()["payment"]
    assert p["id"] == "PAY-0001" and p["mode_name"] == "UPI" and p["reference"] == "UTR123456"
    assert p["status"] == "Recorded manually" and "verif" not in p["status"].lower()
    assert p["paid_on"] == dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))).date().isoformat()
    assert p["by"] == "Demo owner (owner)" and p["outstanding_after"] == before - 5000 == r.json()["outstanding"]
    assert "5,000" in p["receipt"] and p["whatsapp"].startswith("https://wa.me/")
    assert pay(c, mode="cash").json()["payment"]["id"] == "PAY-0002"
    assert c.get("/api/payments/PAY-0001").json()["notes"] == "Paid at the counter"
    assert c.get("/api/payments/PAY-9999").status_code == 404
    msgs = [m["text"] for m in fresh_store.messages("r2") if m.get("notice")]
    assert any("payment mil gaya" in m for m in msgs)  # the shop's receipt
    assert any(a["kind"] == "payment" and "PAY-0001" in a["text"] for a in c.get("/api/activity").json())


def test_same_form_submitted_twice_records_one_payment(c, fresh_store):
    a = pay(c, idempotency_key="form-xyz-789").json()
    b = pay(c, idempotency_key="form-xyz-789").json()
    assert a["payment"]["id"] == b["payment"]["id"] and b["duplicate"] and not a["duplicate"]
    assert a["outstanding"] == b["outstanding"]
    assert fresh_store.db.payments.count_documents({}) == 1
    assert len([m for m in fresh_store.messages("r2") if "payment mil gaya" in m["text"]]) == 1  # one receipt
    assert pay(c, amount=10, idempotency_key="form-xyz-789").status_code == 400  # same key, different payment


def test_payment_validation(c):
    tomorrow = (dt.date.today() + dt.timedelta(days=2)).isoformat()
    assert pay(c, paid_on=tomorrow).status_code == 400
    assert pay(c, paid_on="2020-01-01").status_code == 400
    assert pay(c, paid_on="30/11/2026").status_code == 400
    assert pay(c, mode="cheque").status_code == 400  # needs the cheque number
    assert pay(c, mode="cheque", reference="000123").status_code == 200
    assert pay(c, mode="bitcoin").status_code == 422
    assert pay(c, amount=0).status_code == 422
    assert pay(c, rid="nope").status_code == 404
    yesterday = (dt.date.today() - dt.timedelta(days=1)).isoformat()
    assert pay(c, paid_on=yesterday).json()["payment"]["paid_on"] == yesterday


def test_history_filters_and_today_agree(c):
    yesterday = (dt.date.today() - dt.timedelta(days=1)).isoformat()
    pay(c, rid="r2", amount=1000)
    pay(c, rid="r3", amount=2500, paid_on=yesterday)
    assert len(c.get("/api/payments").json()) == 2
    assert [p["amount"] for p in c.get("/api/payments?shop=r3").json()] == [2500]
    assert [p["amount"] for p in c.get(f"/api/payments?from={yesterday}&to={yesterday}").json()] == [2500]
    assert c.get("/api/payments?status=Recorded manually").json()[0]["status"] == "Recorded manually"
    assert c.get("/api/payments?from=bad").status_code == 422
    # Today counts by recording time: both were recorded now, so both are in the last 24 h
    kpi = next(k for k in c.get("/api/home").json()["kpis"] if k["label"].startswith("Collected"))
    assert kpi["value"] == "₹3,500"
    assert c.get("/api/home").json()["more"]["collections"]["collected_24h"] == 3500
    shop = c.get("/api/shops/r3").json()
    assert shop["payments"][0]["id"] and shop["payments"][0]["paid_on"] == yesterday


def test_old_payments_without_new_fields_still_show(c, fresh_store):
    fresh_store.record_payment("r1", 100)  # the older call shape
    p = c.get("/api/payments").json()[0]
    assert p["amount"] == 100 and p["status"] == "Recorded manually" and p["mode_name"] == "Not given" and p["paid_on"]


def test_upi_settings_preview_and_log(c):
    s = c.get("/api/settings/upi").json()
    assert s["demo"] and s["upi_id"].endswith("@demo")
    q = c.get("/api/settings/upi-qr", params={"upi_id": "agarwal@okaxis"}).json()
    assert q["svg"].startswith("<?xml") or "<svg" in q["svg"]
    assert q["link"].startswith("upi://pay?pa=agarwal%40okaxis")
    assert c.get("/api/settings/upi-qr", params={"upi_id": "not a upi"}).status_code == 422
    assert c.post("/api/settings/upi", json={"upi_id": "bad id"}).status_code == 422
    r = c.post("/api/settings/upi", json={"upi_id": "agarwal@okaxis"}).json()
    assert r == {"upi_id": "agarwal@okaxis", "demo": False}
    assert any("UPI ID changed" in a["text"] for a in c.get("/api/activity").json())


def test_payment_needs_a_manager_and_names_them(c, monkeypatch, fresh_store):
    from app import staff
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")
    staff.ensure_demo_staff(fresh_store)

    def h(u):
        return {"X-Operator-Token": c.post("/api/login", json={"username": u, "password": staff.DEMO_PASSWORD}).json()["token"]}
    assert c.post("/api/retailers/r2/payment", json={"amount": 10, "mode": "cash"}, headers=h("ravi")).status_code == 403
    r = c.post("/api/retailers/r2/payment", json={"amount": 10, "mode": "cash"}, headers=h("vikram")).json()
    assert r["payment"]["by"] == "Vikram (manager)"
    assert c.post("/api/settings/upi", json={"upi_id": "a@okaxis"}, headers=h("vikram")).status_code == 403
