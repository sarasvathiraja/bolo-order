"""Setup > Products: add with duplicate-SKU protection, edit, remove with order counts, words shops say,
import preview (dry run) and import without silent overwrites, and new products flowing into real orders."""
import pytest
from fastapi.testclient import TestClient

from app import main


@pytest.fixture()
def c(fresh_store):
    return TestClient(main.app)


NEW = {"name": "Kaveri Rice 5 kg", "price": 320, "stock": 500, "aliases": "safed chawal", "category": "rice", "brand": "kaveri",
       "per_carton": 10, "pack_rank": 1, "description": "Sona masoori, 5 kg bag", "create": True}


def test_add_refuses_an_existing_sku_and_keeps_the_original(c):
    r = c.put("/api/products/KR5", json=NEW)
    assert r.status_code == 200 and r.json()["added"] and r.json()["product"]["description"] == "Sona masoori, 5 kg bag"
    dup = c.put("/api/products/LB125", json={**NEW, "name": "Not Lifebuoy"})
    assert dup.status_code == 409 and "Lifebuoy" in dup.json()["detail"]
    assert next(p for p in c.get("/api/products").json() if p["sku"] == "LB125")["name"] == "Lifebuoy 125 g"
    c.delete("/api/products/KR5")
    gone = c.put("/api/products/kr5", json=NEW)  # lower case is the same SKU; a removed product is still taken
    assert gone.status_code == 409 and "restore" in gone.json()["detail"]


def test_edit_keeps_removed_state_and_is_logged_with_changes(c):
    c.put("/api/products/KR5", json=NEW)
    r = c.put("/api/products/KR5", json={**NEW, "price": 330, "create": False})
    assert r.status_code == 200 and not r.json()["added"] and r.json()["product"]["price"] == 330
    log = c.get("/api/activity").json()
    assert any("Price 320 → 330" in a["text"] and a["by"] == "Demo owner (owner)" for a in log)
    c.delete("/api/products/KR5")
    c.put("/api/products/KR5", json={**NEW, "price": 340, "create": False})
    assert next(p for p in c.get("/api/products").json() if p["sku"] == "KR5")["active"] is False


def test_remove_counts_orders_that_use_the_product_and_keeps_history(c):
    c.post("/api/chat", json={"retailer_id": "r1", "text": "Lifebuoy 2 carton"})
    c.post("/api/chat", json={"retailer_id": "r1", "text": "haan"})
    u = c.get("/api/products/LB125/usage").json()
    assert u == {"sku": "LB125", "orders": 1, "open_orders": 1}
    r = c.delete("/api/products/LB125")
    assert r.status_code == 409 and "1 open order" in r.json()["detail"]  # billing that order needs the product
    o = c.get("/api/orders").json()[0]
    assert c.get(f"/api/orders/{o['id']}/export.csv").status_code == 200  # billed: no longer open
    assert c.delete("/api/products/LB125").json() == {"ok": True, "orders": 1, "open_orders": 0}
    assert c.get("/api/orders").json()[0]["lines"][0]["sku"] == "LB125"  # the past order still names it
    assert c.get("/api/products/NOPE/usage").status_code == 404


def test_words_add_edit_remove_and_sources(c, fresh_store):
    r = c.post("/api/products/LB125/aliases", json={"word": "  Laal  Bar "})
    assert r.status_code == 200 and "laal bar" in r.json()["product"]["aliases"]
    assert c.post("/api/products/LB125/aliases", json={"word": "laal bar"}).status_code == 409
    assert c.put("/api/products/LB125/aliases/laal bar", json={"word": "lal bar"}).status_code == 200
    assert c.delete("/api/products/LB125/aliases/lifebuoy").status_code == 400  # the brand word stays
    assert c.delete("/api/products/LB125/aliases/lal bar").status_code == 200
    assert c.delete("/api/products/LB125/aliases/lal bar").status_code == 404
    shared = c.post("/api/products/SE1K/aliases", json={"word": "laal sabun"}).json()
    assert shared["also_used_by"] == ["Lifebuoy 125 g"]  # allowed, but the owner is told the shop will be asked
    fresh_store.add_alias("r1", "woh laal wala", "LB125", by="operator")
    v = {p["sku"]: p for p in c.get("/api/products/vocabulary").json()}
    lb = v["LB125"]
    assert {"word": "lifebuoy", "source": "brand"} in lb["words"] and {"word": "laal sabun", "source": "catalogue"} in lb["words"]
    assert lb["learned"][0]["phrase"] == "woh laal wala" and lb["learned"][0]["shop"]
    assert c.post("/api/products/learned/remove", json={"retailer_id": "r1", "phrase": "woh laal wala"}).status_code == 200
    assert fresh_store.learned("r1") == []
    kinds = {a["kind"] for a in c.get("/api/activity").json()}
    assert "vocabulary" in kinds


CSV = ("sku,name,price,stock,aliases\n"
       "LB125,Lifebuoy 125 g,32,4000,\n"           # price changes; aliases left blank -> kept
       "SE1K,Surf Excel 1 kg,{se_price},{se_stock},\n"  # unchanged
       "KR5,Kaveri Rice 5 kg,320,50,safed chawal\n"  # new
       "KR5,Kaveri Rice 5 kg again,330,50,\n"        # duplicate SKU in the file
       "BAD!,Broken,abc,1,\n")                       # invalid


def _csv(c):
    se = next(p for p in c.get("/api/products").json() if p["sku"] == "SE1K")
    return CSV.format(se_price=se["price"], se_stock=se["stock"]).encode()


def test_import_preview_is_a_dry_run_and_shows_every_change(c):
    before = c.get("/api/products").json()
    r = c.post("/api/products/import/preview", files={"file": ("p.csv", _csv(c), "text/csv")})
    assert r.status_code == 200
    p = r.json()
    assert p["counts"] == {"new": 1, "update": 1, "unchanged": 1}
    assert p["duplicates"] == ["KR5"] and p["invalid_count"] == 2
    upd = next(x for x in p["rows"] if x["sku"] == "LB125")
    assert upd["changes"] == [{"field": "price", "label": "Price", "from": 30, "to": 32.0}]  # category and words are kept
    reasons = " ".join(e["reason"] for e in p["invalid"])
    assert "appears twice" in reasons and "SKU" in reasons
    assert c.get("/api/products").json() == before  # nothing saved


def test_import_after_preview_keeps_blank_fields_and_reports_unchanged(c):
    lb = next(p for p in c.get("/api/products").json() if p["sku"] == "LB125")
    r = c.post("/api/products/import", files={"file": ("p.csv", _csv(c), "text/csv")}).json()
    assert (r["added"], r["updated"], r["unchanged"], r["skipped_count"]) == (1, 1, 1, 2)
    now = next(p for p in c.get("/api/products").json() if p["sku"] == "LB125")
    assert now["price"] == 32 and now["aliases"] == lb["aliases"] and now["cat"] == lb["cat"]
    assert any(a["kind"] == "import" for a in c.get("/api/activity").json())


def test_import_preview_rejects_bad_files(c):
    assert c.post("/api/products/import/preview", files={"file": ("p.csv", b"name,price\nx,1\n")}).status_code == 400
    assert c.post("/api/products/import/preview", files={"file": ("p.csv", b"")}).status_code == 400


def test_new_product_and_word_are_matched_and_priced_in_a_new_order(c):
    c.put("/api/products/KR5", json=NEW)
    c.post("/api/products/KR5/aliases", json={"word": "chawal wala bora"})
    rep = c.post("/api/chat", json={"retailer_id": "r1", "text": "chawal wala bora 3 carton"}).json()["replies"]
    assert rep[-1]["card"]["rows"][0]["name"] == "Kaveri Rice 5 kg"
    c.post("/api/chat", json={"retailer_id": "r1", "text": "haan"})
    o = c.get("/api/orders").json()[0]
    assert o["lines"][0]["sku"] == "KR5" and o["total"] == 3 * 10 * 320  # carton size and price from the catalogue
    assert c.delete("/api/products/KR5").status_code == 409  # still in an open order
    c.get(f"/api/orders/{o['id']}/export.csv")
    assert c.delete("/api/products/KR5").status_code == 200
    rep = c.post("/api/chat", json={"retailer_id": "r3", "text": "chawal wala bora 3 carton"}).json()["replies"]
    assert "Kaveri" not in str(rep)  # a removed product is no longer offered


def test_only_owner_changes_products(c, monkeypatch, fresh_store):
    from app import staff
    monkeypatch.setattr(main.settings, "operator_password", "Owner-pass-1")
    staff.ensure_demo_staff(fresh_store)
    tok = c.post("/api/login", json={"username": "vikram", "password": staff.DEMO_PASSWORD}).json()["token"]
    h = {"X-Operator-Token": tok}
    assert c.put("/api/products/KR5", json=NEW, headers=h).status_code == 403
    assert c.post("/api/products/LB125/aliases", json={"word": "x y"}, headers=h).status_code == 403
    assert c.post("/api/products/import/preview", files={"file": ("p.csv", b"sku,name,price,stock\n")}, headers=h).status_code == 403
    assert c.get("/api/products/vocabulary", headers=h).status_code == 200  # reading is fine
