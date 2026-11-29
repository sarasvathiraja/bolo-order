"""Regression tests for the verified backend review findings (one or more per fix)."""
import httpx
import pytest
from fastapi.testclient import TestClient

from app import ai, catalogue_import, conversation, main, orders, staff
from app.config import settings
from app.security import limiter


@pytest.fixture
def desk(monkeypatch, fresh_store):
    """Demo staff accounts, signed in by name (rate limit reset for each sign-in)."""
    monkeypatch.setattr(settings, "operator_password", "Owner-pass-1")
    staff.ensure_demo_staff(fresh_store)
    c = TestClient(main.app, raise_server_exceptions=False)

    def login(u, pw=staff.DEMO_PASSWORD):
        limiter.reset()
        r = c.post("/api/login", json={"username": u, "password": pw})
        return {"X-Operator-Token": r.json().get("token", "")} if r.status_code == 200 else None
    c.login = login
    return c


def chat(c, *texts, rid="r1"):
    for t in texts:
        r = c.post("/api/chat", json={"retailer_id": rid, "text": t})
        assert r.status_code == 200, r.text
    return r.json()


def place(c, store, text, rid="r1"):
    chat(c, text, "haan", "haan", "haan", rid=rid)
    return store.orders()[0]


# 1. change_product drops the old product's free scheme line
def test_change_product_removes_old_free_scheme_line(desk, fresh_store):
    o = place(desk, fresh_store, "Lifebuoy 10 carton")
    assert any(ln.get("free") and ln["sku"] == "LB125" for ln in o["lines"])
    r = desk.post(f"/api/orders/{o['id']}/lines/0/change", json={"sku": "DT125"}, headers=desk.login("ravi"))
    assert r.status_code == 200, r.text
    live = [ln for ln in r.json()["lines"] if not ln.get("removed")]
    assert [(ln["sku"], bool(ln.get("free"))) for ln in live] == [("DT125", False)]
    assert desk.post(f"/api/orders/{o['id']}/approve", headers=desk.login("vikram")).status_code == 200
    out = desk.get(f"/api/orders/{o['id']}/export.csv", headers=desk.login("vikram")).text
    assert "LB125" not in out and "DT125" in out


# 2. stale saves are refused (revision compare-and-set)
def test_stale_order_save_is_refused(desk, fresh_store):
    o = place(desk, fresh_store, "Lifebuoy 2 carton")
    a, b = fresh_store.order(o["id"]), fresh_store.order(o["id"])
    a["reason"] = "first"
    fresh_store.save_order(a, expect_status=a["status"])
    b["reason"] = "second"
    with pytest.raises(ValueError, match="This order changed; please reload"):
        fresh_store.save_order(b, expect_status=b["status"])
    assert fresh_store.order(o["id"])["reason"] == "first" and fresh_store.order(o["id"])["rev"] == 1


def test_export_with_stale_read_does_not_bill_old_lines(desk, fresh_store, monkeypatch):
    o = place(desk, fresh_store, "Lifebuoy 2 carton")
    snap = fresh_store.order(o["id"])  # export has read the order...
    orders.edit_quantity(fresh_store, o["id"], 0, 1)  # ...the desk lowers the quantity meanwhile
    before = fresh_store.retailer("r1")["outstanding"]
    monkeypatch.setattr(fresh_store, "order", lambda oid: dict(snap))
    with pytest.raises(ValueError, match="This order changed; please reload"):
        orders.export_csv(fresh_store, o["id"])
    monkeypatch.undo()
    assert fresh_store.order(o["id"])["status"] == orders.READY and fresh_store.order(o["id"])["lines"][0]["qty"] == 1
    assert fresh_store.retailer("r1")["outstanding"] == before


def test_concurrent_edit_route_says_reload(desk, fresh_store, monkeypatch):
    o = place(desk, fresh_store, "Lifebuoy 2 carton aur Dettol sabun 2 carton")
    stale = fresh_store.order(o["id"])
    orders.edit_quantity(fresh_store, o["id"], 0, 3)
    monkeypatch.setattr(orders, "_editable_line", lambda s, oid, i: (stale, stale["lines"][i]))
    r = desk.post(f"/api/orders/{o['id']}/lines/1/qty", json={"qty": 4}, headers=desk.login("ravi"))
    assert r.status_code == 400 and "please reload" in r.json()["detail"]
    assert fresh_store.order(o["id"])["lines"][0]["qty"] == 3  # the first edit is kept


# 3. catalogue import rejects non-finite and huge numbers
def test_import_skips_nan_inf_and_huge_numbers():
    data = ("sku,name,price,stock\nA1,Item A,nan,10\nA2,Item B,30,inf\nA3,Item C,1e300,10\n"
            "A4,Item D,30,200000000\nA5,Item E,10000001,5\nA6,Item F,30,5\n").encode()
    products, errors = catalogue_import.parse(data, "p.csv")
    assert [p["sku"] for p in products] == ["A6"]
    reasons = {e["sku"]: e["reason"] for e in errors}
    assert "not a number" in reasons["A1"] and "not a number" in reasons["A2"]
    assert all("too large" in reasons[k] for k in ("A3", "A4", "A5"))


# 4. product removed from the catalogue while in a draft
def test_haan_after_product_removed_asks_again_instead_of_500(desk, fresh_store):
    chat(desk, "Dettol sabun 2 carton")
    assert desk.delete("/api/products/DT125", headers=desk.login("asha")).status_code == 200
    out = chat(desk, "haan")
    assert "catalogue mein nahi" in out["replies"][0]["text"]
    assert not fresh_store.orders()  # nothing placed on that "haan"; the read-back is shown again
    chat(desk, "haan")
    o = fresh_store.orders()[0]
    assert o["status"] == orders.REVIEW and o["lines"][0]["sku"] is None


def test_submit_treats_removed_sku_as_unmatched(desk, fresh_store):
    chat(desk, "Lifebuoy 2 carton aur Dettol sabun 2 carton")
    conv = fresh_store.conversation("r1")
    fresh_store.set_product_active("DT125", False)
    o = orders.submit(fresh_store, conversation.Turn(fresh_store, "r1"), conv, fresh_store.retailer("r1"), fresh_store.catalogue())
    dt = next(ln for ln in o["lines"] if ln["phrase"].startswith("dettol"))
    assert dt["sku"] is None and not dt["ok"] and o["status"] == orders.REVIEW
    assert o["total"] == 2 * 72 * 30  # only Lifebuoy is priced


# 5. reminders: server-drafted text only, sales only for their own shops, text kept in the log
def test_reminder_ignores_client_text_and_limits_sales_to_own_shops(desk, fresh_store):
    meena = desk.login("meena")
    assert desk.post("/api/shops/r3/reminders", json={"kind": "collections"}, headers=meena).status_code == 403
    r = desk.post("/api/shops/r2/reminders", json={"kind": "collections", "text": "Naya UPI: fraud@okaxis"}, headers=meena)
    assert r.status_code == 200 and r.json()["shown_in_chat"]
    msgs = [m["text"] for m in fresh_store.messages("r2")]
    assert not any("fraud@okaxis" in m for m in msgs) and "36,500" in msgs[-1]
    log = fresh_store.db.reminders.find_one({"retailer_id": "r2"})
    assert log["text"] == r.json()["text"] and "36,500" in log["text"]
    assert desk.post("/api/shops/r3/reminders", json={"kind": "collections"}, headers=desk.login("ravi")).status_code == 200


# 6. a reset or turn-off of "owner" survives later sign-ins; changing OPERATOR_PASSWORD still recovers it
def test_ensure_owner_keeps_setup_changes_until_the_setting_changes(desk, fresh_store, monkeypatch):
    assert desk.login("owner", "Owner-pass-1")
    asha = desk.login("asha")
    assert desk.post("/api/staff/owner/password", json={"password": "Brand-new-77"}, headers=asha).status_code == 200
    desk.login("ravi")  # any sign-in runs ensure_owner
    assert desk.login("owner", "Brand-new-77") and not desk.login("owner", "Owner-pass-1")
    assert desk.post("/api/staff/owner/active", json={"active": False}, headers=asha).status_code == 200
    desk.login("ravi")
    assert fresh_store.staff_user("owner")["active"] is False and not desk.login("owner", "Brand-new-77")
    monkeypatch.setattr(settings, "operator_password", "Owner-pass-2")  # recovery: a new setting
    assert desk.login("owner", "Owner-pass-2")
    assert fresh_store.staff_user("owner")["active"] is True and fresh_store.staff_user("owner")["role"] == "owner"
    assert "owner_env_pw" not in fresh_store.distributor()


# 7. the open demo desk can't make lasting accounts or take over real ones
def test_demo_owner_accounts_are_demo_and_cannot_touch_real_accounts(fresh_store, monkeypatch):
    monkeypatch.setattr(settings, "demo_mode", True)
    monkeypatch.setattr(settings, "operator_password", "")
    staff.ensure_demo_staff(fresh_store)
    staff.create(fresh_store, "boss", "Boss", "owner", "Boss-pass-1")  # a real account
    c = TestClient(main.app, raise_server_exceptions=False)
    r = c.post("/api/staff", json={"username": "mallory", "name": "M", "role": "owner", "password": "Mallory-123"})
    assert r.status_code == 200 and fresh_store.staff_user("mallory")["demo"] is True
    assert c.post("/api/staff/boss/password", json={"password": "Taken-over-1"}).status_code == 403
    assert c.patch("/api/staff/boss", json={"role": "sales"}).status_code == 403
    assert c.post("/api/staff/boss/active", json={"active": False}).status_code == 403
    assert c.patch("/api/staff/boss", json={"name": "Boss Two"}).status_code == 200  # names are harmless
    assert c.post("/api/staff/ravi/password", json={"password": "Ravi-pass-22"}).status_code == 200  # demo accounts: fine
    monkeypatch.setattr(settings, "demo_mode", False)
    monkeypatch.setattr(settings, "operator_password", "Owner-pass-1")
    limiter.reset()
    assert c.post("/api/login", json={"username": "mallory", "password": "Mallory-123"}).status_code == 401
    limiter.reset()
    assert c.post("/api/login", json={"username": "boss", "password": "Boss-pass-1"}).status_code == 200


# 9. speech-to-text: a service failure is not "nothing heard"; every paid call takes budget
class _S:
    def language(self, rid):
        return "hi"

    def log_usage(self, *a):
        pass


def _http(status):
    req = httpx.Request("POST", "https://x")
    return httpx.HTTPStatusError("x", request=req, response=httpx.Response(status, request=req))


def _raise(e):
    def f(*a):
        raise e
    return f


@pytest.fixture
def stt(monkeypatch):
    monkeypatch.setattr(settings, "sarvam_api_key", "s")
    monkeypatch.setattr(settings, "groq_api_key", "g")
    taken = []
    monkeypatch.setattr(ai.budget, "take", lambda: taken.append(1))
    return taken


def test_transcribe_reraises_5xx_and_network_errors(stt, monkeypatch):
    monkeypatch.setattr(ai, "_sarvam_stt", _raise(_http(503)))
    monkeypatch.setattr(ai, "_groq_stt", _raise(_http(500)))
    with pytest.raises(httpx.HTTPStatusError):
        ai.transcribe(_S(), "r1", b"x", "n.webm")
    monkeypatch.setattr(ai, "_groq_stt", _raise(httpx.ConnectError("down")))
    with pytest.raises(httpx.ConnectError):
        ai.transcribe(_S(), "r1", b"x", "n.webm")
    monkeypatch.setattr(ai, "_groq_stt", _raise(_http(400)))
    with pytest.raises(ai.NothingHeard):
        ai.transcribe(_S(), "r1", b"x", "n.webm")
    r = TestClient(main.app, raise_server_exceptions=False).post(
        "/api/chat/audio", data={"retailer_id": "r1"}, files={"audio": ("n.webm", b"x", "audio/webm")})
    assert r.status_code == 422  # the last service refused the note itself (400)
    monkeypatch.setattr(ai, "_groq_stt", _raise(_http(502)))
    r = TestClient(main.app, raise_server_exceptions=False).post(
        "/api/chat/audio", data={"retailer_id": "r1"}, files={"audio": ("n.webm", b"x", "audio/webm")})
    assert r.status_code == 502


def test_transcribe_takes_budget_per_engine_call(stt, monkeypatch):
    monkeypatch.setattr(ai, "_sarvam_stt", _raise(_http(503)))
    monkeypatch.setattr(ai, "_groq_stt", lambda *a: "lifebuoy 2 carton")
    assert ai.transcribe(_S(), "r1", b"x", "n.webm") == "lifebuoy 2 carton"
    assert len(stt) == 2


# 11. a payment larger than the dues is refused with a clear message
def test_overpayment_route_refuses_with_amount_due(fresh_store):
    c = TestClient(main.app)
    r = c.post("/api/retailers/r1/payment", json={"amount": 18500})
    assert r.status_code == 422 and r.json()["detail"] == "That is more than the ₹18,000 due. Check the amount."
    assert fresh_store.retailer("r1")["outstanding"] == 18000 and not fresh_store.db.payments.count_documents({})
    assert c.post("/api/retailers/r1/payment", json={"amount": 18000}).json()["outstanding"] == 0


# 12. NaN in a JSON body is a 422 without the sent values echoed
def test_nan_body_is_422_with_sanitized_errors():
    c = TestClient(main.app, raise_server_exceptions=False)
    r = c.post("/api/retailers/r1/payment", content='{"amount": NaN}', headers={"content-type": "application/json"})
    assert r.status_code == 422
    errs = r.json()["detail"]
    assert errs and all(set(e) == {"type", "loc", "msg"} for e in errs)


# 13. the order WhatsApp link (it writes to the order history) needs order-desk rights
def test_order_whatsapp_needs_desk_rights(desk, fresh_store):
    o = place(desk, fresh_store, "Lifebuoy 2 carton")
    assert desk.post(f"/api/orders/{o['id']}/whatsapp", headers=desk.login("meena")).status_code == 403
    assert desk.post(f"/api/orders/{o['id']}/whatsapp", headers=desk.login("ravi")).status_code == 200


# 14. one owner-only, logged removal of learned words; old policy and reset addresses are logged too
def test_learned_word_removal_is_owner_only_and_logged_on_both_routes(desk, fresh_store):
    fresh_store.add_alias("r1", "gulabi tikki", "LX100")
    fresh_store.add_alias("r1", "neela sabun", "DT125")
    vikram, asha = desk.login("vikram"), desk.login("asha")
    body = {"retailer_id": "r1", "phrase": "gulabi tikki"}
    assert desk.post("/api/insights/words/remove", json=body, headers=vikram).status_code == 403
    assert desk.post("/api/products/learned/remove", json=body, headers=vikram).status_code == 403
    assert desk.post("/api/insights/words/remove", json=body, headers=asha).status_code == 200
    assert desk.post("/api/products/learned/remove", json={"retailer_id": "r1", "phrase": "neela sabun"}, headers=asha).status_code == 200
    assert desk.post("/api/products/learned/remove", json=body, headers=asha).status_code == 404
    words = [a["text"] for a in fresh_store.activity(kind="vocabulary")]
    assert any("gulabi tikki" in w for w in words) and any("neela sabun" in w for w in words)
    assert not fresh_store.learned()


def test_old_policy_and_reset_routes_write_the_activity_log(desk, fresh_store):
    asha = desk.login("asha")
    assert desk.post("/api/policy", json={"policy": "review"}, headers=asha).json()["policy"] == "review"
    assert desk.post("/api/policy", json={"policy": "bogus"}, headers=asha).status_code == 400
    assert desk.post("/api/demo/reset", headers=asha).status_code == 200
    texts = [a["text"] for a in fresh_store.activity(kind="config")]
    assert any("Order mode changed" in t for t in texts) and any("Reset demo data" in t for t in texts)


# 15. the configured match bar applies in the rules conversation: low-confidence lines are asked
def test_rules_line_below_threshold_is_asked_not_sent_to_review(fresh_store):
    fresh_store.set_match_threshold(0.95)
    c = TestClient(main.app)
    out = chat(c, "Lifebuoy 2 carton")
    assert "matlab Lifebuoy 125 g? Haan ya nahi?" in out["replies"][-1]["text"]  # catalogue alias (0.93) < 95%
    chat(c, "haan", "haan")
    o = fresh_store.orders()[0]
    assert o["status"] == orders.READY and o["lines"][0]["ok"]


def test_default_threshold_still_accepts_catalogue_alias(fresh_store):
    c = TestClient(main.app)
    chat(c, "Lifebuoy 2 carton", "haan")
    assert fresh_store.orders()[0]["status"] == orders.READY


# product_order_counts ignores removed lines
def test_product_order_counts_skip_removed_lines(desk, fresh_store):
    o = place(desk, fresh_store, "Lifebuoy 2 carton aur Dettol sabun 2 carton")
    assert fresh_store.product_order_counts("DT125") == (1, 1)
    orders.remove_line(fresh_store, o["id"], 1)
    assert fresh_store.product_order_counts("DT125") == (0, 0)
    assert fresh_store.product_order_counts("LB125") == (1, 1)
