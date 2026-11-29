"""Checks for the code-review fixes: input validation, API 404s, the daily AI cap,
stock taken between read-back and "haan", payments, and the rate limiter."""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import ai, main, security


@pytest.fixture()
def client():
    return TestClient(main.app)


def say(c, text, rid="r1"):
    r = c.post("/api/chat", json={"retailer_id": rid, "text": text})
    assert r.status_code == 200
    return r.json()


def test_reset_rejects_unknown_retailer_and_saves_nothing(client, fresh_store):
    assert client.post("/api/chat/not-a-shop/reset").status_code == 404
    assert fresh_store.db.conversations.count_documents({"retailer_id": "not-a-shop"}) == 0
    assert client.post("/api/chat/r1/reset").status_code == 200


def test_voice_rejects_unknown_retailer(client):
    assert client.post("/api/tts", json={"retailer_id": "nobody", "text": "namaste"}).status_code == 404


def test_unknown_api_address_is_404_not_the_web_page(client):
    r = client.get("/api/does-not-exist")
    assert r.status_code == 404 and r.json()["detail"] == "Not found"
    assert client.post("/api/nothing/here").status_code == 404


def test_daily_budget_counts_and_resets_each_day(monkeypatch):
    b = ai.DailyBudget(2)
    b.take()
    b.take()
    with pytest.raises(ai.BudgetExceeded):
        b.take()
    b.day = "1999-01-01"  # a new day starts fresh
    b.take()
    assert ai.DailyBudget(0).limit == 0  # 0 means no cap
    for _ in range(5):
        ai.DailyBudget(0).take()


def test_ai_cap_reached_falls_back_to_rules_without_calling_the_model(client, monkeypatch):
    monkeypatch.setattr(ai.settings, "groq_api_key", "test")
    monkeypatch.setattr(ai, "budget", SimpleNamespace(take=lambda: (_ for _ in ()).throw(ai.BudgetExceeded())))
    monkeypatch.setattr(ai.httpx, "post", lambda *a, **k: pytest.fail("model must not be called past the cap"))
    assert say(client, "Lifebuoy 2 carton")["mode"] == "confirm"
    say(client, "haan")
    assert client.get("/api/orders").json()[0]["engine"] == "rules (daily AI limit reached)"


def test_voice_cap_reached_gives_a_clear_message(client, monkeypatch):
    monkeypatch.setattr(ai.settings, "sarvam_api_key", "test")
    monkeypatch.setattr(ai, "budget", SimpleNamespace(take=lambda: (_ for _ in ()).throw(ai.BudgetExceeded())))
    r = client.post("/api/tts", json={"retailer_id": "r1", "text": "namaste"})
    assert r.status_code == 429 and "browser voice" in r.json()["detail"]


def test_stock_taken_before_haan_sends_order_to_review(client, fresh_store):
    say(client, "Lifebuoy 2 carton")  # read-back shown while stock is still there
    sku = next(p["sku"] for p in fresh_store.products() if p["name"].startswith("Lifebuoy 125"))
    fresh_store.set_stock(sku, 0)  # another order or the shelf took it before the retailer said haan
    say(client, "haan")
    o = client.get("/api/orders").json()[0]
    assert o["status"] == "Needs review" and o["reason"].startswith("Stock changed: Lifebuoy 125")


def test_overpayment_is_refused_and_small_rounding_clears_dues(fresh_store):
    import pytest
    from app.store import Overpayment
    r = fresh_store.retailer("r1")
    with pytest.raises(Overpayment, match="more than the ₹18,000 due"):
        fresh_store.record_payment("r1", r["outstanding"] + 500)
    assert fresh_store.retailer("r1")["outstanding"] == r["outstanding"]
    after = fresh_store.record_payment("r1", r["outstanding"] + 0.5)  # within ₹1 rounding: dues go to zero, never negative
    assert after["outstanding"] == 0
    assert fresh_store.db.payments.count_documents({"retailer_id": "r1"}) == 1


def test_rate_limiter_forgets_idle_clients():
    rl = security.RateLimiter()
    rl.SWEEP_EVERY = 3
    rl.check("chat:a", 30)
    rl._buckets["chat:a"] = (29, -1000.0)  # idle for a long time
    rl.check("chat:b", 30)
    rl.check("chat:c", 30)  # third check sweeps
    assert "chat:a" not in rl._buckets and "chat:c" in rl._buckets


def test_client_ip_uses_forwarded_header_only_behind_a_trusted_proxy(monkeypatch):
    req = SimpleNamespace(headers={"x-forwarded-for": "203.0.113.9, 10.0.0.1"}, client=SimpleNamespace(host="10.0.0.1"))
    monkeypatch.setattr(security.settings, "trust_proxy", False)
    assert security.client_ip(req) == "10.0.0.1"
    monkeypatch.setattr(security.settings, "trust_proxy", True)
    assert security.client_ip(req) == "203.0.113.9"
