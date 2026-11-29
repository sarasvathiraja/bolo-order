"""Setup > Order rules (as the code enforces them), review mode with a record, demo reset, and owner-only
admin diagnostics that report real outcomes and never include keys."""
import json

import pytest
from fastapi.testclient import TestClient

from app import ai, diagnostics, engine, main, staff
from app.observability import metrics


@pytest.fixture()
def c(fresh_store):
    metrics.reset()
    return TestClient(main.app)


def test_rules_show_real_thresholds_and_mode(c):
    r = c.get("/api/setup/rules").json()
    assert r["policy"] == "auto" and [m["active"] for m in r["modes"]] == [True, False]
    rules = {x["id"]: x for x in r["rules"]}
    assert set(rules) >= {"credit", "confidence", "review", "availability", "quantity", "substitution"}
    assert f"{engine.CONFIDENCE_BAR:.0%}" in rules["confidence"]["config"]
    assert "50" in rules["quantity"]["config"]
    assert all(x["state"] == "Always on" for k, x in rules.items() if k != "review")


def test_review_mode_changes_how_the_next_order_lands_and_is_logged(c):
    r = c.post("/api/setup/policy", json={"policy": "review"}).json()
    assert r["policy"] == "review" and next(x for x in r["rules"] if x["id"] == "review")["state"] == "Every order"
    c.post("/api/chat", json={"retailer_id": "r1", "text": "Lifebuoy 2 carton"})
    c.post("/api/chat", json={"retailer_id": "r1", "text": "haan"})
    o = c.get("/api/orders").json()[0]
    assert o["status"] == "Needs review" and o["reason"] == "Policy: review every order"
    assert c.post("/api/setup/policy", json={"policy": "sometimes"}).status_code == 422
    assert any("Order mode changed" in a["text"] for a in c.get("/api/activity").json())


def test_demo_reset_restores_samples_keeps_staff_and_logs_it(c, fresh_store):
    staff.ensure_demo_staff(fresh_store)
    c.post("/api/retailers/r2/payment", json={"amount": 100, "mode": "cash"})
    assert c.post("/api/setup/reset").json() == {"ok": True}
    assert c.get("/api/payments").json() == [] and fresh_store.staff_user("asha")
    assert c.get("/api/activity").json()[0]["text"].startswith("Reset demo data")


def test_demo_reset_is_refused_outside_demo_mode(c, monkeypatch, fresh_store):
    monkeypatch.setattr(main.settings, "demo_mode", False)
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")
    tok = c.post("/api/login", json={"username": "owner", "password": "Owner-pass-1"}).json()["token"]
    assert c.post("/api/setup/reset", headers={"X-Operator-Token": tok}).status_code == 403


def test_diagnostics_owner_only(c, monkeypatch, fresh_store):
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")
    staff.ensure_demo_staff(fresh_store)
    for u, code in (("vikram", 403), ("ravi", 403), ("meena", 403), ("asha", 200)):
        tok = c.post("/api/login", json={"username": u, "password": staff.DEMO_PASSWORD}).json()["token"]
        assert c.get("/api/diagnostics", headers={"X-Operator-Token": tok}).status_code == code
        assert c.get("/api/activity", headers={"X-Operator-Token": tok}).status_code == code
    assert c.get("/api/diagnostics").status_code == 401


def test_diagnostics_without_keys_says_not_set_up(c):
    d = c.get("/api/diagnostics").json()
    s = {x["id"]: x for x in d["services"]}
    assert all(x["status"] == "off" and not x["configured"] for x in s.values())
    assert s["llm"]["fallback"] == "Rules engine" and s["stt"]["fallback"] == "Browser speech recognition"
    assert "Not set up" in s["voice"]["status_text"]


def test_diagnostics_reports_real_failures_and_never_keys(c, monkeypatch):
    monkeypatch.setattr(diagnostics.settings, "groq_api_key", "gsk_SECRET_GROQ_KEY_123")
    monkeypatch.setattr(diagnostics.settings, "sarvam_api_key", "sk_SECRET_SARVAM_KEY_456")
    monkeypatch.setattr(ai.breaker, "open_until", 0.0)
    d = c.get("/api/diagnostics").json()
    s = {x["id"]: x for x in d["services"]}
    assert s["llm"]["configured"] and s["llm"]["status"] == "idle"  # set up but no result yet: not "healthy"
    assert s["stt"]["provider"] == "Sarvam" and s["stt"]["model"]
    metrics.incr("ai_fallback")
    metrics.incr("ai_error_http_404")
    d = c.get("/api/diagnostics").json()
    llm = next(x for x in d["services"] if x["id"] == "llm")
    assert llm["status"] == "bad" and llm["failed"] == 1 and llm["detail"] == {"error http_404": 1}
    metrics.incr("ai_ok")
    llm = next(x for x in c.get("/api/diagnostics").json()["services"] if x["id"] == "llm")
    assert llm["status"] == "warn"
    text = json.dumps(c.get("/api/diagnostics").json()) + json.dumps(c.get("/api/setup/rules").json())
    assert "SECRET" not in text and "gsk_" not in text and "sk_" not in text
    assert "mongodb://" not in text


def test_diagnostics_lists_recent_events(c):
    c.post("/api/settings/upi", json={"upi_id": "agarwal@okaxis"})
    ev = c.get("/api/diagnostics").json()["events"]
    assert ev[0]["kind"] == "config" and "UPI" in ev[0]["text"]


class _AIResp:
    status_code = 200

    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        pass

    def json(self):
        return {"choices": [{"message": {"content": self.content}}]}


AI_085 = ('{"items":[{"phrase":"lifebuoy","sku_candidates":["LB125"],"quantity":2,"unit":"carton",'
          '"product_confidence":0.85,"pack_confidence":0.85}]}')


def _ai_chat(c, monkeypatch):
    monkeypatch.setattr(ai.settings, "groq_api_key", "k")
    monkeypatch.setattr(ai.httpx, "post", lambda *a, **k: _AIResp(AI_085))
    c.post("/api/chat/r1/reset")
    return c.post("/api/chat", json={"retailer_id": "r1", "text": "lifebuoy do carton"}).json()


def test_match_threshold_default_is_80_and_accepts_085(c, monkeypatch, fresh_store):
    r = c.get("/api/setup/rules").json()
    assert r["match_threshold"] == 80 and r["threshold_range"] == [60, 95]
    assert fresh_store.match_threshold() == engine.CONFIDENCE_BAR == 0.8
    assert _ai_chat(c, monkeypatch)["mode"] == "confirm"
    line = {"sku": "LB125", "cp": .85, "ck": .85}
    assert engine.line_ok(line) and engine.line_ok(line, fresh_store.match_threshold())


def test_owner_raises_threshold_to_90_and_085_line_is_asked(c, monkeypatch, fresh_store):
    r = c.post("/api/setup/threshold", json={"percent": 90}).json()
    assert r["match_threshold"] == 90 and fresh_store.match_threshold() == 0.9
    assert "90%" in next(x for x in r["rules"] if x["id"] == "confidence")["config"]
    reply = _ai_chat(c, monkeypatch)
    assert reply["mode"] != "confirm"
    draft = fresh_store.conversation("r1")["draft"]
    assert draft[0].get("ask") == ["LB125"] and "90%" in draft[0]["cat_chk"]
    assert not engine.line_ok({"sku": "LB125", "cp": .85, "ck": .85}, fresh_store.match_threshold())
    log = c.get("/api/activity").json()
    assert any(a["text"] == "Match confidence threshold changed from 80% to 90%" for a in log)


def test_threshold_out_of_range_is_422_and_unchanged(c, fresh_store):
    for bad in (59, 96, 0, 100, "high", 0.9):
        assert c.post("/api/setup/threshold", json={"percent": bad}).status_code == 422
    assert fresh_store.match_threshold() == 0.8


def test_threshold_is_owner_only(c, monkeypatch, fresh_store):
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")
    staff.ensure_demo_staff(fresh_store)
    for u, code in (("vikram", 403), ("ravi", 403), ("meena", 403), ("asha", 200)):
        tok = c.post("/api/login", json={"username": u, "password": staff.DEMO_PASSWORD}).json()["token"]
        assert c.post("/api/setup/threshold", json={"percent": 85}, headers={"X-Operator-Token": tok}).status_code == code
    assert fresh_store.match_threshold() == 0.85
    hit = next(a for a in c.get("/api/activity", headers={"X-Operator-Token": tok}).json() if "threshold" in a["text"])
    assert hit["text"].endswith("from 80% to 85%") and hit["by_username"] == "asha"
