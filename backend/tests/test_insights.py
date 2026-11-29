"""Insights drill-downs: every list is the real records behind a figure, and the totals agree with /api/metrics."""
import pytest
from fastapi.testclient import TestClient

from app import main, staff


@pytest.fixture()
def client(fresh_store):
    return TestClient(main.app)


def say(c, text, rid="r1"):
    r = c.post("/api/chat", json={"retailer_id": rid, "text": text})
    assert r.status_code == 200, r.text
    return r.json()


def make_orders(c):
    """A mix like a real morning: clean, clarified, Hindi, over-credit, a corrected word, a call request."""
    say(c, "Bhai, laal wala sabun 5 carton, Surf ke 2 bade packet, aur tel ke 10 dabbe bhej dena")
    say(c, "Fortune")
    say(c, "haan")                                             # clean after one question
    say(c, "Aashirvaad atta 10 packet", rid="r3")
    assert say(c, "5 kg", rid="r3")["mode"] == "confirm"     # which pack? one question
    say(c, "haan", rid="r3")
    say(c, "Lifebuoy 5 carton", rid="r2")
    say(c, "haan", rid="r2")                                   # over credit: stopped for review
    say(c, "Gulabi tikki 3 packet")
    say(c, "haan")                                             # unknown word: staff fixes it
    oid = next(o["id"] for o in c.get("/api/orders").json() if o["lines"][0]["phrase"] == "gulabi tikki")
    assert c.post(f"/api/orders/{oid}/lines/0/approve", json={"sku": "LX100"}).status_code == 200
    assert c.post(f"/api/orders/{oid}/approve").json()["status"] == "Ready for billing"
    say(c, "Gulabi tikki 3 packet")
    say(c, "haan")                                             # uses the learned word
    say(c, "mujhe kisi insaan se baat karni hai", rid="r3")    # asks for a person
    return oid


def test_totals_reconcile_with_metrics(client):
    make_orders(client)
    m = client.get("/api/metrics").json()
    s = client.get("/api/insights").json()
    assert m["orders"] >= 5
    assert s["north_star"] == {"value": m["north_star"]["value"], "total": m["north_star"]["total"], "share": m["north_star"]["share"]}
    for k in ("line_accuracy", "first_time_right", "needs_review", "credit_flags", "learned_aliases", "open_callbacks",
              "minutes_saved", "cost_per_order", "cost_total"):
        assert s[k] == m[k], k


def test_empty_database_gives_zeros_and_empty_lists(client):
    m = client.get("/api/metrics").json()
    s = client.get("/api/insights").json()
    assert s["north_star"] == {"value": 0, "total": 0, "share": 0} and s["line_accuracy"] == m["line_accuracy"] == 0
    for path in ("orders", "lines", "review", "credit", "words", "callbacks", "time"):
        assert client.get(f"/api/insights/{path}").json()["rows"] == [], path
    assert client.get("/api/insights").json()["period"]["from"] is None


def test_order_breakdown_matches_main_goal_and_explains_each_order(client):
    fixed = make_orders(client)
    m = client.get("/api/metrics").json()["north_star"]
    ob = client.get("/api/insights/orders").json()
    assert ob["hands_free"]["value"] == m["value"] and ob["counted"] == m["total"]
    assert len(ob["rows"]) == ob["orders"] == len(client.get("/api/orders").json())
    by = {r["id"]: r for r in ob["rows"]}
    assert by[fixed]["staff_intervention"] and not by[fixed]["hands_free"] and by[fixed]["staff_steps"]
    assert "Approved by staff" in by[fixed]["why_not"]
    first = min(ob["rows"], key=lambda r: r["id"])
    assert first["asked_question"] and first["items_understood"] == first["items_total"] == 3
    over = next(r for r in ob["rows"] if r["retailer_id"] == "r2")
    assert "Over the credit limit" in over["why_not"] and over["status"] == "Needs review"
    assert all(r["why_not"] == [] for r in ob["rows"] if r["hands_free"])


def test_line_rows_back_both_understanding_figures(client):
    make_orders(client)
    m = client.get("/api/metrics").json()
    ln = client.get("/api/insights/lines").json()
    assert ln["understood"]["share"] == m["line_accuracy"] and ln["first_time"]["share"] == m["first_time_right"]
    assert ln["lines"] == len(ln["rows"]) == sum(len(o["lines"]) for o in client.get("/api/orders").json()
                                                  if o["status"] not in ("Rejected", "Cancelled by retailer"))
    oil = next(r for r in ln["rows"] if r["phrase"] == "tel")
    assert oil["asked"] and oil["matched"] and not oil["first_time"] and oil["product"]
    assert any(r["how"] == "learned alias" for r in ln["rows"])
    said = [r for r in ln["rows"] if not r["free"]]  # free scheme lines are not counted in the share
    assert ln["understood"]["total"] == len(said)


def test_review_queue_credit_and_callbacks(client):
    make_orders(client)
    q = client.get("/api/insights/review").json()
    assert q["count"] == client.get("/api/metrics").json()["needs_review"] == 1  # the over-credit order
    assert {r["reason"] for r in q["rows"]} == {"Credit limit exceeded"}
    assert all(r["waiting_minutes"] >= 0 for r in q["rows"]) and sum(r["open_lines"] for r in q["rows"]) == 0
    cr = client.get("/api/insights/credit").json()["rows"]
    assert len(cr) == 1 and cr[0]["retailer_id"] == "r2" and cr[0]["over_by"] > 0
    assert cr[0]["outstanding"] + cr[0]["other_open"] + cr[0]["order_total"] - cr[0]["limit"] == pytest.approx(cr[0]["over_by"])
    assert cr[0]["outcome"] == "Stopped, waiting for a manager"
    cb = client.get("/api/insights/callbacks").json()
    assert cb["open"] == client.get("/api/metrics").json()["open_callbacks"] == 1 and cb["rows"][0]["retailer_id"] == "r3"


def test_words_show_origin_and_real_uses(client):
    fixed = make_orders(client)
    w = client.get("/api/insights/words").json()
    assert w["count"] == 1
    row = w["rows"][0]
    assert row["phrase"] == "gulabi tikki" and row["sku"] == "LX100" and row["product"]
    assert row["origin"]["order_id"] == fixed and row["origin"]["by"] == "Demo owner (owner)"
    assert row["uses"] == 1 and row["used_in"][0]["order_id"] != fixed
    one = client.get("/api/insights/words/r1/gulabi tikki").json()
    assert one["key"] == row["key"]
    assert client.get("/api/insights/words/r1/nothing").status_code == 404


def test_estimates_show_their_inputs(client):
    make_orders(client)
    m = client.get("/api/metrics").json()
    t = client.get("/api/insights/time").json()
    assert t["minutes_saved"] == m["minutes_saved"] == len(t["rows"]) * m["minutes_per_manual_order"]
    assert t["assisted_minutes"] is None  # no assisted-time setting exists; the screen says so
    c = client.get("/api/insights/cost").json()
    assert c["orders"] == m["orders"] and c["cost_per_order"] == m["cost_per_order"]
    assert round(sum(r["cost"] for r in c["rows"]), 2) == m["cost_total"]
    msg = next(r for r in c["rows"] if r["kind"] == "bot_message")
    assert msg["amount"] == m["usage"]["bot_message"] and msg["rate"] == m["rates"]["message"]


def test_remove_word_needs_an_owner_and_really_forgets(client, monkeypatch, fresh_store):
    make_orders(client)
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")
    staff.ensure_demo_staff(fresh_store)

    tokens = {}

    def login(u):  # one sign-in per person: the login rate limit allows only a few
        if u not in tokens:
            tokens[u] = client.post("/api/login", json={"username": u, "password": staff.DEMO_PASSWORD}).json()["token"]
        return {"X-Operator-Token": tokens[u]}
    body = {"retailer_id": "r1", "phrase": "gulabi tikki"}
    assert client.get("/api/insights/words").status_code == 401
    assert client.get("/api/insights/words", headers=login("ravi")).status_code == 200  # read-only lists: any staff
    assert client.post("/api/insights/words/remove", json=body, headers=login("ravi")).status_code == 403
    assert client.post("/api/insights/words/remove", json=body, headers=login("vikram")).status_code == 403  # owner only
    r = client.post("/api/insights/words/remove", json=body, headers=login("asha"))
    assert r.status_code == 200 and r.json()["removed"]["sku"] == "LX100" and "Asha" in r.json()["by"]
    assert client.get("/api/metrics", headers=login("vikram")).json()["learned_aliases"] == 0
    assert client.post("/api/insights/words/remove", json=body, headers=login("asha")).status_code == 404
    monkeypatch.setattr(main.settings, "operator_password", "")
    out = say(client, "Gulabi tikki 3 packet")  # matched by the catalogue again, not the removed word
    assert "Lux 100 g" not in out["replies"][-1]["text"]


# ---------- period filter (last N days) and the daily series ----------
def _age(store, oid, days):
    """Move an order back in time, as if it was placed `days` days ago."""
    import datetime as dt
    o = store.order(oid)
    store.db.orders.update_one({"id": oid}, {"$set": {"created_at": o["created_at"] - dt.timedelta(days=days)}})


def test_period_filter_reconciles_and_leaves_out_older_orders(client, fresh_store):
    make_orders(client)
    every = client.get("/api/insights").json()
    old = client.get("/api/orders").json()[-1]["id"]          # the first order placed
    _age(fresh_store, old, 20)
    for days in (1, 7, 30):
        m = client.get(f"/api/metrics?days={days}").json()
        s = client.get(f"/api/insights?days={days}").json()
        assert s["north_star"] == {k: m["north_star"][k] for k in ("value", "total", "share")}, days
        for k in ("line_accuracy", "first_time_right", "needs_review", "credit_flags", "learned_aliases", "open_callbacks",
                  "minutes_saved", "cost_per_order", "cost_total", "orders"):
            assert s[k] == m[k], (days, k)
        assert s["period"]["days"] == days
        rows = client.get(f"/api/insights/orders?days={days}").json()["rows"]
        assert (old in [r["id"] for r in rows]) == (days == 30), days
    assert client.get("/api/insights?days=30").json()["orders"] == every["orders"]
    assert client.get("/api/insights?days=7").json()["orders"] == every["orders"] - 1
    # no param = all time, exactly as before
    assert client.get("/api/insights").json()["north_star"] == every["north_star"]
    assert client.get("/api/insights?days=0").status_code == 422


def test_daily_series_reconciles_with_the_period(client, fresh_store):
    make_orders(client)
    old = client.get("/api/orders").json()[-1]["id"]
    _age(fresh_store, old, 3)
    ser = client.get("/api/insights/series?days=7").json()["days"]
    assert len(ser) == 7 and ser == sorted(ser, key=lambda d: d["date"])
    s = client.get("/api/insights?days=7").json()["north_star"]
    assert sum(d["total"] for d in ser) == s["total"] and sum(d["hands_free"] for d in ser) == s["value"]
    assert sum(d["total"] > 0 for d in ser) == 2                # today and three days ago: real days only
    assert all(d["rate"] is None for d in ser if d["total"] == 0)
    assert ser[-1]["total"] == s["total"] - 1


def test_previous_period_only_when_it_had_orders(client, fresh_store):
    make_orders(client)
    assert client.get("/api/insights?days=7").json()["previous"] is None
    assert client.get("/api/insights").json()["previous"] is None
    old = client.get("/api/orders").json()[-1]["id"]
    _age(fresh_store, old, 9)                                     # falls in the 7 days before the last 7
    prev = client.get("/api/insights?days=7").json()["previous"]
    assert prev is not None and prev["total"] == 1
