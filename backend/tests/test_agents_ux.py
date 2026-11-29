"""Agents screen: categories, priority, shared shop context, reminder dedupe, next best actions, linkable co-pilot answers."""
import datetime as dt

import pytest
from fastapi.testclient import TestClient

from app import agents, main


@pytest.fixture()
def client():
    return TestClient(main.app)


def board(c):
    r = c.get("/api/agents/board")
    assert r.status_code == 200
    return r.json()


def by_shop(rows):
    return {x["shop"]: x for x in rows}


def test_collection_categories_are_data_backed(client, fresh_store):
    rows = by_shop(board(client)["collections"])
    assert rows["Gupta General Store"]["category"] == "Overdue payment"  # overdue ₹14,500 (and 91% used)
    assert rows["Ramesh Kirana Store"]["category"] == "Payment reminder due"  # ₹18,000, 30% used, nothing overdue
    # high credit use without anything overdue is never called overdue
    fresh_store.db.retailers.update_one({"id": "r1"}, {"$set": {"outstanding": 50000}})
    # ₹20,000 or more due, low credit use, nothing overdue
    fresh_store.db.retailers.update_one({"id": "r4"}, {"$set": {"outstanding": 21000, "limit": 200000}})
    rows = by_shop(board(client)["collections"])
    assert rows["Ramesh Kirana Store"]["category"] == "Approaching credit limit" and rows["Ramesh Kirana Store"]["overdue"] == 0
    assert rows["Khan Traders"]["category"] == "High outstanding"
    for x in rows.values():
        assert (x["category"] == "Overdue payment") == (x["overdue"] > 0)


def test_overdue_is_never_more_than_what_is_owed(client, fresh_store):
    fresh_store.db.retailers.update_one({"id": "r5"}, {"$set": {"outstanding": 2000}})  # seed overdue is ₹4,500
    assert by_shop(board(client)["collections"])["Devi Stores"]["overdue"] == 2000


def test_collections_priority_overdue_then_credit_then_amount(client):
    rows = client.get("/api/agents/collections").json()
    assert [r["shop"] for r in rows[:3]] == ["Gupta General Store", "Devi Stores", "Patel Provision"]
    keys = [agents.priority(r) for r in rows]
    assert keys == sorted(keys)
    assert board(client)["collections"] == rows


def test_reorder_rows_say_why_with_real_data_and_cross_check_credit(client):
    rows = by_shop(board(client)["reorder"])
    devi = rows["Devi Stores"]
    assert devi["days_since"] == 15 and devi["usual_every_days"] == 7 and devi["overdue_days"] == 8
    assert devi["last_order_source"] == "before_app" and devi["last_order_id"] is None
    assert devi["reason"] == "Usually orders every 7 days. Last order was 15 days ago (before using Bolo Order), 8 days later than usual."
    assert devi["collect_first"] and devi["context"] == "₹4,500 overdue — collect first"
    assert devi["suggested_action"].startswith("Collect ₹4,500 first")
    assert not rows["Ramesh Kirana Store"]["collect_first"] and rows["Ramesh Kirana Store"]["context"] is None
    assert "lost" not in " ".join(r["reason"] for r in rows.values()).lower()


def test_real_orders_set_the_last_order_and_rhythm(client, fresh_store):
    client.post("/api/chat", json={"retailer_id": "r1", "text": "Lifebuoy 2 carton"})
    client.post("/api/chat", json={"retailer_id": "r1", "text": "haan"})
    oid = fresh_store.retailer_orders("r1", limit=1)[0]["id"]
    h = agents.history(fresh_store, fresh_store.retailer("r1"))
    assert h["last_order_id"] == oid and h["last_order_source"] == "app" and h["since"] == 0 and h["every_basis"] == "records"
    assert "Ramesh Kirana Store" not in by_shop(board(client)["reorder"])
    # three app orders 10 days apart (and the last one 25 days ago): the gap now comes from the app
    fresh_store.db.orders.update_one({"id": oid}, {"$set": {"created_at": agents.now() - dt.timedelta(days=25)}})
    for days in (35, 45):
        fresh_store.db.orders.insert_one({**fresh_store.order(oid), "id": f"X{days}",
                                          "idempotency_key": f"k{days}", "distributor_id": fresh_store.did,
                                          "created_at": agents.now() - dt.timedelta(days=days)})
    row = by_shop(board(client)["reorder"])["Ramesh Kirana Store"]
    assert row["usual_every_days"] == 10 and row["days_since"] == 25 and row["every_basis"] == "app"
    assert row["last_order_id"] == oid and "(in Bolo Order)" in row["reason"]


def test_last_reminder_at_per_kind(client):
    assert by_shop(board(client)["collections"])["Gupta General Store"]["last_reminder_at"] is None
    assert client.post("/api/shops/r2/reminders", json={"kind": "collections"}).status_code == 200
    client.post("/api/shops/r5/reminders", json={"kind": "reorder"})
    b = board(client)
    at = by_shop(b["collections"])["Gupta General Store"]["last_reminder_at"]
    assert at and (agents.now() - dt.datetime.fromisoformat(at)).total_seconds() < 60
    assert by_shop(b["reorder"])["Devi Stores"]["last_reminder_at"]
    assert by_shop(b["collections"])["Devi Stores"]["last_reminder_at"] is None  # only that kind


def test_next_actions_rank_by_money_and_collect_first(client):
    r = client.get("/api/agents/next-actions").json()
    items = r["items"]
    assert 3 <= len(items) <= 5 and "money at stake" in r["rule"]
    assert [a["impact"] for a in items] == sorted((a["impact"] for a in items), reverse=True)
    assert len({a["retailer_id"] for a in items}) == len(items)  # one push per shop
    devi = next(a for a in items if a["shop"] == "Devi Stores")
    assert devi["kind"] == "collections" and devi["title"] == "Collect ₹4,500 overdue from Devi Stores"
    assert "late to reorder; collect first" in devi["why"]
    gupta = next(a for a in items if a["shop"] == "Gupta General Store")
    assert gupta["why"].startswith("₹36,500 due in all, 91%") and gupta["link"].startswith("https://wa.me/")
    ramesh = next(a for a in items if a["shop"] == "Ramesh Kirana Store")
    assert ramesh["kind"] == "reorder" and ramesh["impact"] > 0 and ramesh["title"].startswith("Remind Ramesh Kirana Store to reorder")
    # a reminder sent in the last 24 hours drops the action
    client.post("/api/shops/r2/reminders", json={"kind": "collections"})
    assert "Gupta General Store" not in [a["shop"] for a in client.get("/api/agents/next-actions").json()["items"]]


def test_board_counts_and_next_actions_match_lists(client):
    b = board(client)
    assert len(b["reorder"]) == len(client.get("/api/agents/reorder").json())
    assert len(b["collections"]) == len(client.get("/api/agents/collections").json())
    assert b["next_actions"] == client.get("/api/agents/next-actions").json()["items"]
    assert b["high_outstanding"] == 20000 and b["near_limit_pct"] == 80 and set(b["rules"]) == {"collections", "reorder", "next_actions"}


def test_copilot_rows_carry_shop_and_order_links(client):
    a = client.post("/api/agents/copilot", json={"question": "Who owes the most?"}).json()
    assert a["links"][0] == {"Shop": {"shop": "r2"}, "payments": "r2"} and len(a["links"]) == len(a["rows"])
    assert {"name": "Gupta General Store", "id": "r2"} in a["entities"]["shops"]
    client.post("/api/chat", json={"retailer_id": "r1", "text": "Lifebuoy 2 carton"})
    client.post("/api/chat", json={"retailer_id": "r1", "text": "haan"})
    o = client.post("/api/agents/copilot", json={"question": "show the latest orders"}).json()
    assert o["steps"][0]["tool"] == "recent_orders" and o["rows"][0]["Shop"] == "Ramesh Kirana Store"
    oid = o["rows"][0]["Order"]
    assert o["links"][0] == {"Shop": {"shop": "r1"}, "Order": {"order": oid}} and oid in o["entities"]["orders"]
    assert oid in o["answer"]


def test_model_sees_facts_and_ids_not_drafts(fresh_store):
    _, res = agents._run_tool(fresh_store, "collections_due", {})
    assert res[0]["id"] and all("text" not in x and "link" not in x for x in res)
    _, res = agents._run_tool(fresh_store, "reorder_due", {})
    assert all(set(x) <= set(agents._MODEL_KEYS) for x in res)


def test_due_soon_shops_are_listed_separately_and_never_in_next_actions(client, fresh_store):
    b = board(client)
    soon = by_shop(b["reorder_soon"])
    # Gupta ordered 4 days ago and usually every 5: due in 1 day. Khan (3 of 7) is 4 days away: not soon.
    assert set(soon) == {"Gupta General Store"}
    g = soon["Gupta General Store"]
    assert g["status"] == "due_soon" and g["due_in_days"] == 1 and g["overdue_days"] == 0 and "due in 1 day" in g["reason"]
    assert all(r["status"] == "overdue" and r["due_in_days"] is None for r in b["reorder"])
    assert not set(soon) & set(by_shop(b["reorder"]))
    reorder_pushes = [a["shop"] for a in b["next_actions"] if a["kind"] == "reorder"]
    assert "Gupta General Store" not in reorder_pushes
    # a shop exactly 2 days away is due soon; 3 days away is not
    fresh_store.db.retailers.update_one({"id": "r4"}, {"$set": {"last_order_days": 5}})
    assert "Khan Traders" in by_shop(board(client)["reorder_soon"])
    fresh_store.db.retailers.update_one({"id": "r4"}, {"$set": {"last_order_days": 4}})
    assert "Khan Traders" not in by_shop(board(client)["reorder_soon"])


def test_estimated_order_value_prices_the_usual_items(client, fresh_store):
    cat = {p["sku"]: p for p in fresh_store.products()}
    devi = fresh_store.retailer("r5")
    want = sum(q * (cat[s]["per_carton"] if u == "carton" else 1) * cat[s]["price"] for s, q, u in devi["last"])
    row = by_shop(board(client)["reorder"])["Devi Stores"]
    assert row["estimated_order_value"] == round(want) > 0
    assert row["item_names"] == [cat[s]["name"] for s, _, _ in devi["last"]] and row["area"] == "Ram Nagar"
    # a usual item no longer sold: no partial guess
    fresh_store.db.products.update_one({"sku": devi["last"][0][0]}, {"$set": {"active": False}})
    assert by_shop(board(client)["reorder"])["Devi Stores"]["estimated_order_value"] is None


def test_board_lists_and_counts_are_consistent(client):
    b = board(client)
    ids = [r["id"] for r in b["reorder"] + b["reorder_soon"]]
    assert len(ids) == len(set(ids))
    assert len(b["reorder"]) == 4 and len(b["reorder_soon"]) == 1
    assert all(r["area"] for r in b["collections"])
