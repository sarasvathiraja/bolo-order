"""Agents: the co-pilot answers from read-only tools (AI or router), reorder and collections drafts."""
import json

import pytest
from fastapi.testclient import TestClient

from app import agents, ai, main


@pytest.fixture()
def client():
    return TestClient(main.app)


def ask(c, q):
    r = c.post("/api/agents/copilot", json={"question": q})
    assert r.status_code == 200
    return r.json()


def test_copilot_without_key_routes_to_the_right_tool(client):
    a = ask(client, "Who owes the most?")
    assert a["engine"] == "rules" and a["steps"][0]["tool"] == "top_dues"
    assert a["answer"].startswith("Gupta General Store: ₹36,500 due")
    assert ask(client, "what's running out")["steps"][0]["tool"] == "low_stock"
    assert ask(client, "which shops haven't ordered in 10 days")["steps"][0] == {"tool": "shops_not_ordered", "args": {"days": 10}, "rows": 2}
    assert "I can answer" in ask(client, "tell me a joke")["answer"]
    today = ask(client, "how many orders today")
    assert today["steps"][0]["args"] == {"days": 1} and "in the last 24 hours" in today["answer"]


def test_copilot_ai_picks_tools_and_answers_from_results(client, monkeypatch):
    monkeypatch.setattr(ai.settings, "groq_api_key", "test")
    replies = iter([
        {"tool_calls": [{"id": "c1", "type": "function", "function": {"name": "top_dues", "arguments": '{"n": 2}'}}]},
        {"content": "Gupta General Store owes the most: ₹36,500."},
    ])
    seen = []

    class R:
        def __init__(self, body): self.body = body
        def raise_for_status(self): pass
        def json(self): return {"choices": [{"message": self.body}]}

    def fake_post(url, json=None, **k):
        seen.append(json)
        return R(next(replies))
    monkeypatch.setattr(agents.httpx, "post", fake_post)
    a = ask(client, "who owes the most")
    assert a["engine"] == "AI agent" and a["answer"] == "Gupta General Store owes the most: ₹36,500."
    assert a["steps"] == [{"tool": "top_dues", "args": {"n": 2}, "rows": 2}]
    tool_msg = seen[1]["messages"][-1]
    assert tool_msg["role"] == "tool" and "Gupta General Store" in tool_msg["content"]
    assert {t["function"]["name"] for t in seen[0]["tools"]} == set(agents.TOOLS)  # only read-only tools are offered


def test_copilot_ignores_unknown_tools_and_falls_back_on_failure(client, monkeypatch):
    monkeypatch.setattr(ai.settings, "groq_api_key", "test")

    def boom(*a, **k):
        raise TimeoutError()
    monkeypatch.setattr(agents.httpx, "post", boom)
    a = ask(client, "who owes the most")
    assert a["engine"] == "rules" and a["steps"][0]["tool"] == "top_dues"


def test_tool_arguments_are_clamped(fresh_store):
    args, res = agents._run_tool(fresh_store, "top_dues", {"n": 9999, "evil": "x"})
    assert args == {"n": 60} and len(res) == 6
    args, _ = agents._run_tool(fresh_store, "shops_not_ordered", {"days": "-5"})
    assert args == {"days": 1}


def test_tools_are_read_only(fresh_store):
    before = json.dumps([fresh_store.retailers(), fresh_store.products(), fresh_store.orders()], default=str, sort_keys=True)
    for name in agents.TOOLS:
        agents._run_tool(fresh_store, name, {})
    after = json.dumps([fresh_store.retailers(), fresh_store.products(), fresh_store.orders()], default=str, sort_keys=True)
    assert before == after


def test_reorder_agent_lists_overdue_shops_with_drafts_in_their_language(client):
    rows = client.get("/api/agents/reorder").json()
    assert rows[0]["shop"] == "Devi Stores" and all(r["overdue_days"] >= 0 for r in rows)
    tamil = next(r for r in rows if r["shop"] == "Murugan Stores")
    assert tamil["lang"] == "ta" and tamil["text"].startswith("வணக்கம் Murugan Stores!") and tamil["link"].startswith("https://wa.me/")
    assert "Gupta General Store" not in [r["shop"] for r in rows]  # ordered 4 days ago, usually every 5


def test_recent_order_takes_a_shop_off_the_reorder_list(client):
    client.post("/api/chat", json={"retailer_id": "r5", "text": "Lifebuoy 2 carton"})
    client.post("/api/chat", json={"retailer_id": "r5", "text": "haan"})
    assert "Devi Stores" not in [r["shop"] for r in client.get("/api/agents/reorder").json()]


def test_collections_helper_drafts_polite_reminders_with_upi(client):
    rows = client.get("/api/agents/collections").json()
    assert rows[0]["shop"] == "Gupta General Store" and rows[0]["near_limit"] is True
    assert "₹36,500" in rows[0]["text"] and "agarwaldistributors@demo" in rows[0]["text"]
    assert next(r for r in rows if r["shop"] == "Murugan Stores")["text"].startswith("வணக்கம்")


def test_agents_need_staff_login_outside_demo(client, monkeypatch):
    monkeypatch.setattr(main.settings, "operator_password", "pw")
    assert client.get("/api/agents/reorder").status_code == 401
    assert client.post("/api/agents/copilot", json={"question": "dues"}).status_code == 401


def test_copilot_returns_a_table_and_a_summary_line(client, fresh_store):
    a = ask(client, "Who owes the most?")
    assert a["rows"][0] == {"Shop": "Gupta General Store", "Dues": "₹36,500", "Credit used": "91%"}
    assert a["summary"] == "Gupta General Store owes the most: ₹36,500."
    fresh_store.db.retailers.update_one({"id": "r2"}, {"$set": {"outstanding": 45000}})
    assert ask(client, "who owes the most")["summary"] == "Gupta General Store needs attention: over the credit limit."
    stock = ask(client, "what's running out")
    assert set(stock["rows"][0]) == {"Product", "Cartons left"} and stock["summary"].endswith("cartons left.")
    assert ask(client, "tell me a joke")["rows"] == []


def test_indian_grouping_in_tables():
    assert agents._inr(106000) == "₹1,06,000" and agents._inr(950) == "₹950" and agents._inr(1234567) == "₹12,34,567"


def test_copilot_ai_answer_includes_rows_from_the_last_tool(client, monkeypatch):
    monkeypatch.setattr(ai.settings, "groq_api_key", "test")
    replies = iter([
        {"tool_calls": [{"id": "c1", "type": "function", "function": {"name": "top_dues", "arguments": "{}"}}]},
        {"content": "Gupta General Store owes the most."},
    ])

    class R:
        def __init__(self, body): self.body = body
        def raise_for_status(self): pass
        def json(self): return {"choices": [{"message": self.body}]}
    monkeypatch.setattr(agents.httpx, "post", lambda *a, **k: R(next(replies)))
    a = ask(client, "who owes the most")
    assert a["engine"] == "AI agent" and a["summary"] == "Gupta General Store owes the most."
    assert a["rows"][0]["Shop"] == "Gupta General Store"
