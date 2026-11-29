"""Distributor brings their own products in; retailers pay dues by UPI."""
import io

from fastapi.testclient import TestClient
from openpyxl import Workbook

from app import main


def client():
    main.store().reset()
    return TestClient(main.app)


def test_template_then_csv_import_adds_and_updates():
    c = client()
    tpl = c.get("/api/products/template.csv").text
    assert tpl.startswith("sku,name,category")
    csv_ = ("SKU,Name,Price,Stock,Aliases,Brand,Per carton\n"
            "LB125,Lifebuoy 125 g,32,5000,laal sabun,lifebuoy,72\n"       # update: new price
            "NB1L,Nandini Toned Milk 1 L,54,300,haal|nandini milk,nandini,12\n"  # new product
            "BAD SKU!,Broken,abc,1,,,\n")                                  # skipped, reported
    r = c.post("/api/products/import", files={"file": ("p.csv", csv_.encode(), "text/csv")}).json()
    assert (r["added"], r["updated"], r["skipped_count"]) == (1, 1, 1) and r["total_products"] == 47
    prods = {p["sku"]: p for p in c.get("/api/products").json()}
    assert prods["LB125"]["price"] == 32 and prods["NB1L"]["aliases"] == ["haal", "nandini milk", "nandini"]
    rep = c.post("/api/chat", json={"retailer_id": "r1", "text": "Nandini 2 carton"}).json()["replies"]
    assert rep[-1]["card"]["rows"][0]["name"] == "Nandini Toned Milk 1 L"
    rep = c.post("/api/chat", json={"retailer_id": "r6", "text": "நந்தினி ரெண்டு பெட்டி"}).json()["replies"]
    assert rep[-1]["card"]["rows"][0]["name"] == "Nandini Toned Milk 1 L"  # new brand is matched from Tamil script too


def test_excel_import_and_bad_files():
    c = client()
    wb = Workbook()
    ws = wb.active
    ws.append(["sku", "name", "price", "stock"])
    ws.append(["KX1", "Kaveri Rice 5 kg", 320, 50])
    buf = io.BytesIO()
    wb.save(buf)
    r = c.post("/api/products/import", files={"file": ("p.xlsx", buf.getvalue())}).json()
    assert r["added"] == 1
    assert c.post("/api/products/import", files={"file": ("p.csv", b"name,price\nx,1\n")}).status_code == 400
    assert c.post("/api/products/import", files={"file": ("p.csv", b"x" * (2 * 1024 * 1024 + 5))}).status_code == 413


def test_balance_reply_has_upi_link_and_payment_receipt():
    c = client()
    rep = c.post("/api/chat", json={"retailer_id": "r1", "text": "Mera balance kitna hai?"}).json()["replies"][-1]
    assert rep["pay"]["amount"] == 18000 and rep["pay"]["link"].startswith("upi://pay?pa=agarwaldistributors%40demo")
    assert "am=18000.00" in rep["pay"]["link"] and rep["pay"]["demo"]
    assert c.get("/api/retailers/r1/upi-qr.svg").headers["content-type"].startswith("image/svg")
    assert c.post("/api/retailers/r1/payment", json={"amount": 5000}).json()["outstanding"] == 13000
    m = c.get("/api/chat/r1").json()["messages"][-1]
    assert "5,000 ka payment mil gaya" in m["text"]
    assert c.post("/api/retailers/r6/payment", json={"amount": 99999}).status_code == 422  # more than due: refused
    c.post("/api/retailers/r6/payment", json={"amount": 8000})
    assert next(d for d in c.get("/api/retailers/dues").json() if d["id"] == "r6")["outstanding"] == 0
    rep = c.post("/api/chat", json={"retailer_id": "r6", "text": "en baaki evvalavu"}).json()["replies"][-1]
    assert rep.get("pay") is None  # nothing owed, no pay button
    assert c.post("/api/settings/upi", json={"upi_id": "not a upi"}).status_code == 422
    assert c.post("/api/settings/upi", json={"upi_id": "agarwal@okaxis"}).status_code == 200


def test_owner_can_add_edit_remove_and_restore_a_product():
    client_ = client()
    r = client_.put("/api/products/TEST1", json={"name": "Test Soap 100 g", "price": 25, "stock": 10, "aliases": "test sabun"})
    assert r.status_code == 200 and r.json()["added"] is True
    r = client_.put("/api/products/TEST1", json={"name": "Test Soap 100 g", "price": 27, "stock": 12})
    assert r.json()["added"] is False
    p = next(x for x in client_.get("/api/products").json() if x["sku"] == "TEST1")
    assert p["price"] == 27 and p["active"] is True
    assert client_.delete("/api/products/TEST1").status_code == 200
    assert main.store().catalogue().get("TEST1") is None  # removed products can't be ordered
    assert client_.post("/api/products/TEST1/restore").status_code == 200
    assert client_.delete("/api/products/NOPE").status_code == 404
    bad = client_.put("/api/products/TEST2", json={"name": "", "price": -1, "stock": 1})
    assert bad.status_code == 422
