"""End-to-end tests of the core flow, using an in-memory MongoDB and no AI key."""
import mongomock
import pytest
from fastapi.testclient import TestClient

from app import main
from app.store import Store


@pytest.fixture()
def client():
    from app.ai import breaker
    from app.security import limiter
    limiter.reset()
    breaker.fails, breaker.open_until = 0, 0.0
    s = Store(mongomock.MongoClient().db)
    s.reset()
    main.use_store(s)
    return TestClient(main.app)


def say(c, text, rid="r1"):
    r = c.post("/api/chat", json={"retailer_id": rid, "text": text})
    assert r.status_code == 200
    last = r.json()["replies"][-1]
    return last.get("speech") or last["text"], r.json()["mode"]


def test_starts_without_keys(client):
    st = client.get("/api/status").json()
    assert st["ai"] is False and "key not set" in st["message"]
    assert len(client.get("/api/products").json()) == 46


def test_main_order_clarify_confirm(client):
    text, mode = say(client, "Bhai, laal wala sabun 5 carton, Surf ke 2 bade packet, aur tel ke 10 dabbe bhej dena")
    assert mode == "ask" and "Fortune ya Saffola" in text
    text, mode = say(client, "Fortune")
    assert mode == "confirm" and "Lifebuoy 125 g" in text and "Surf Excel 1 kg" in text and "Order bhej doon" in text
    text, mode = say(client, "haan")
    assert "confirm" in text and "Delivery" in text
    o = client.get("/api/orders").json()[0]
    assert o["status"] == "Ready for billing" and o["total"] == 12870


def test_no_duplicate_order_on_repeat_haan(client):
    say(client, "Lifebuoy 2 carton")
    say(client, "haan")
    text, _ = say(client, "haan")
    assert "duplicate nahi bana" in text
    assert len(client.get("/api/orders").json()) == 1


def test_credit_limit_goes_to_review(client):
    say(client, "Lifebuoy 5 carton", rid="r2")
    text, _ = say(client, "haan", rid="r2")
    assert "approval" in text
    o = client.get("/api/orders").json()[0]
    assert o["status"] == "Needs review" and o["reason"] == "Credit limit exceeded"


def test_correction_is_learned_for_next_order(client):
    say(client, "Gulabi tikki 3 packet")
    say(client, "haan")
    oid = client.get("/api/orders").json()[0]["id"]
    assert client.post(f"/api/orders/{oid}/lines/0/approve", json={"sku": "LX100"}).status_code == 200
    assert client.post(f"/api/orders/{oid}/approve").json()["status"] == "Ready for billing"
    assert client.get("/api/aliases").json()[0]["sku"] == "LX100"
    text, mode = say(client, "Gulabi tikki 3 packet")
    assert mode == "confirm" and "Lux 100 g" in text


def test_partial_stock_and_out_of_stock(client):
    text, _ = say(client, "Saffola Gold 1 litre 30 carton")
    assert "sirf 25 carton" in text
    say(client, "haan")
    text, _ = say(client, "Tide 10 packet", rid="r3")
    assert "stock nahi hai" in text


def test_unusual_quantity_and_repeat_order(client):
    text, _ = say(client, "Lifebuoy 50 carton")
    assert "50 carton, sahi hai" in text
    client.post("/api/chat/r1/reset")
    text, mode = say(client, "Pichli baar jaisa bhej do")
    assert mode == "confirm" and "Order bhej doon" in text


def test_nothing_understood_offers_frequent_items(client):
    r = client.post("/api/chat", json={"retailer_id": "r1", "text": "hmm"}).json()["replies"][-1]
    assert r["text"].startswith("Maaf kijiye") and len(r["buttons"]) == 5


def test_metrics(client):
    say(client, "Lifebuoy 2 carton")
    say(client, "haan")
    m = client.get("/api/metrics").json()
    assert m["north_star"]["value"] == 1 and m["north_star"]["total"] == 1 and m["cost_per_order"] > 0
    assert m["north_star"]["label"] == "Orders placed without manual help"


def test_north_star_excludes_orders_that_needed_review(client):
    say(client, "Lifebuoy 2 carton")
    say(client, "haan")
    say(client, "Lifebuoy 5 carton", rid="r2")  # over the credit limit: goes to review
    say(client, "haan", rid="r2")
    ns = client.get("/api/metrics").json()["north_star"]
    assert (ns["value"], ns["total"], ns["share"]) == (1, 2, 50)


class FakeResp:
    status_code = 200

    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        pass

    def json(self):
        return {"choices": [{"message": {"content": self.content}}]}


def test_ai_candidates_validated_against_catalogue(client, monkeypatch):
    from app import ai
    monkeypatch.setattr(ai.settings, "groq_api_key", "test")
    items = ('{"items":[{"phrase":"laal wala sabun","sku_candidates":["LB125"],"quantity":5,"unit":"carton",'
             '"product_confidence":0.94,"pack_confidence":0.91},{"phrase":"tel","sku_candidates":["FS1L","SG1L","ZZ999"],'
             '"quantity":10,"unit":"dabba","product_confidence":0.4,"pack_confidence":0.4}]}')
    monkeypatch.setattr(ai.httpx, "post", lambda *a, **k: FakeResp(items))
    text, mode = say(client, "laal wala sabun 5 carton aur tel ke 10 dabbe")
    assert mode == "ask" and "Fortune ya Saffola" in text
    say(client, "Fortune")
    say(client, "haan")
    o = client.get("/api/orders").json()[0]
    assert o["engine"] == "AI model" and "ZZ999" in o["lines"][1]["ai"]["invented"] and o["lines"][1]["sku"] == "FS1L"


def test_ai_failure_falls_back_to_rules(client, monkeypatch):
    from app import ai
    monkeypatch.setattr(ai.settings, "groq_api_key", "test")

    def boom(*a, **k):
        raise TimeoutError()
    monkeypatch.setattr(ai.httpx, "post", boom)
    _, mode = say(client, "Lifebuoy 2 carton")
    assert mode == "confirm"
    client.post("/api/chat", json={"retailer_id": "r1", "text": "haan"})
    assert client.get("/api/orders").json()[0]["engine"].startswith("rules fallback")


def test_balance_by_voice(client):
    text, mode = say(client, "Mera balance kitna hai?")
    assert "bakaya ₹18,000" in text and "₹42,000" in text and mode == "idle"


def test_order_status_by_voice(client):
    text, _ = say(client, "Mera order kahan hai?")
    assert "koi order nahi" in text
    say(client, "Lifebuoy 2 carton")
    say(client, "haan")
    text, _ = say(client, "Mera order kahan pahuncha?")
    assert "BO-1001" in text and "billing ke liye taiyaar" in text


def test_talk_to_a_person_is_flagged(client):
    text, _ = say(client, "Mujhe distributor se baat karni hai")
    assert "call karenge" in text
    h = client.get("/api/handoffs").json()
    assert h[0]["status"] == "open" and h[0]["retailer_name"] == "Ramesh Kirana Store"
    assert client.get("/api/metrics").json()["open_callbacks"] == 1
    assert client.post(f"/api/handoffs/{h[0]['id']}/resolve").status_code == 200


def test_question_mid_order_keeps_the_draft(client):
    say(client, "tel 10 dabbe")
    text, mode = say(client, "Mera balance kitna hai?")
    assert "poora nahi hua" in text and mode == "ask"


def test_order_with_numbers_is_not_a_question(client):
    _, mode = say(client, "Lifebuoy 2 carton, status jaldi")
    assert mode == "confirm"


class JsonResp:
    status_code = 200

    def __init__(self, data):
        self.data = data

    def raise_for_status(self):
        pass

    def json(self):
        return self.data


def test_no_speech_keys_falls_back_to_browser(client):
    st = client.get("/api/status").json()
    assert st["providers"] == {"interpretation": "Rules engine", "translation": "Built-in templates", "speech_to_text": "Browser", "voice": "Browser"}
    r = client.post("/api/chat/audio", data={"retailer_id": "r1"}, files={"audio": ("n.webm", b"x")})
    assert r.status_code == 400 and "Speech key not set" in r.json()["detail"]
    assert client.post("/api/tts", json={"retailer_id": "r1", "text": "Namaste"}).status_code == 400


def test_sarvam_speech_in_and_voice_out(client, monkeypatch):
    from app import ai
    monkeypatch.setattr(ai.settings, "sarvam_api_key", "test")
    calls = []

    def fake(url, **k):
        calls.append((url, k.get("data") or k.get("json")))
        if url.endswith("/speech-to-text"):
            return JsonResp({"transcript": "Lifebuoy 2 carton bhej do"})
        return JsonResp({"audios": ["UklGRg=="]})
    monkeypatch.setattr(ai.httpx, "post", fake)
    st = client.get("/api/status").json()
    assert st["providers"]["speech_to_text"] == "Sarvam" and st["voice_server"] is True
    r = client.post("/api/chat/audio", data={"retailer_id": "r1", "seconds": "6"}, files={"audio": ("n.webm", b"x")})
    assert r.json()["transcript"] == "Lifebuoy 2 carton bhej do"
    assert calls[0][1]["mode"] == "translit" and calls[0][1]["model"] == "saaras:v3"
    v = client.post("/api/tts", json={"retailer_id": "r1", "text": "Total ₹4,320."}).json()
    assert v["audio"] == "UklGRg==" and "rupaye" in calls[1][1]["text"] and calls[1][1]["target_language_code"] == "hi-IN"
    u = client.get("/api/metrics").json()["usage"]
    assert u["audio_seconds"] == 6 and u["tts_chars"] > 0


def place(client, text, rid="r1"):
    say(client, text, rid)
    say(client, "haan", rid)
    return client.get("/api/orders").json()[0]


def test_operator_marks_out_of_stock_and_retailer_accepts_substitute(client):
    o = place(client, "Lifebuoy 5 carton aur chhota Colgate 2 carton")
    subs = client.get(f"/api/orders/{o['id']}/lines/0/substitutes").json()
    assert subs and subs[0]["cat"] == "soap"
    assert next(s for s in subs if s["sku"] == "LX100")["price_diff"] == 1440  # 5 cartons of Lux cost ₹1,440 more
    o = client.post(f"/api/orders/{o['id']}/lines/0/substitute", json={"sku": "LX100"}).json()
    assert o["status"] == "Waiting for retailer"
    msgs = client.get("/api/chat/r1").json()["messages"]
    assert "5 carton Lux 100 g (₹12,240, ₹1,440 zyada) bhej dein" in msgs[-1]["text"] and msgs[-1]["buttons"][0] == "Haan, badal do"
    text, _ = say(client, "Haan, badal do")
    assert "Lux 100 g bhejenge" in text
    o = client.get(f"/api/orders/{o['id']}").json()
    assert f"Naya total ₹{o['total']:,.0f}." in text  # the retailer sees the revised total, not the original
    assert o["status"] == "Ready for billing" and o["lines"][0]["sku"] == "LX100" and o["lines"][0]["substituted_from"] == "LB125"


def test_retailer_declines_substitute_item_removed(client):
    o = place(client, "Lifebuoy 5 carton aur chhota Colgate 2 carton")
    client.post(f"/api/orders/{o['id']}/lines/0/substitute", json={})
    text, _ = say(client, "Nahi, hata do")
    assert "hata diya" in text
    o = client.get(f"/api/orders/{o['id']}").json()
    assert o["lines"][0]["removed"] and o["total"] == 5280 and o["status"] == "Ready for billing"
    csv = client.get(f"/api/orders/{o['id']}/export.csv").text
    assert "LB125" not in csv and "CG100" in csv


def test_recheck_short_stock_asks_retailer_automatically(client):
    o = place(client, "Lifebuoy 5 carton", rid="r2")  # over credit -> Needs review
    s = main.store()
    s.set_stock("LB125", 10)  # stock ran out after the order was placed
    o = client.post(f"/api/orders/{o['id']}/approve").json()
    assert o["status"] == "Waiting for retailer"
    assert "stock khatam" in client.get("/api/chat/r2").json()["messages"][-1]["text"]
    assert client.post(f"/api/orders/{o['id']}/call").json()["handoff"].startswith("H-")


def test_first_requests_together_seed_once(monkeypatch):
    import threading
    s = Store(mongomock.MongoClient().db)
    from app import deps
    monkeypatch.setattr(deps, "_store", None)
    monkeypatch.setattr(deps.Store, "connect", classmethod(lambda cls, url: s))
    ts = [threading.Thread(target=deps.store) for _ in range(8)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(s.retailers()) == 6 and len(s.products()) == 46


def test_adding_a_product_never_wipes_data(client):
    say(client, "Lifebuoy 2 carton")
    say(client, "haan")
    s = main.store()
    s.db.products.insert_one({"distributor_id": "d1", "sku": "NEW1", "name": "New 1", "cat": "x", "brand": "new",
                              "rank": 1, "per_carton": 1, "price": 1, "stock": 1, "aliases": ["new"]})
    s.seed_if_empty()
    assert len(s.orders()) == 1 and len(s.products()) == 47


def test_credit_counts_unbilled_orders(client):
    # Gupta has Rs 3,500 left; each order is Rs 2,112, so the second must go to review
    for _ in range(2):
        say(client, "Rin 2 carton", rid="r2")
        say(client, "haan", rid="r2")
    statuses = [o["status"] for o in client.get("/api/orders").json()]
    assert statuses == ["Needs review", "Ready for billing"]
    text, _ = say(client, "Mera balance kitna hai?", rid="r2")
    assert "pending orders: ₹4,224" in text and "₹0 tak" in text


def test_stock_is_not_oversold(client):
    say(client, "Bourbon 15 carton", rid="r3")
    say(client, "haan", rid="r3")
    text, _ = say(client, "Bourbon 15 carton", rid="r4")
    assert "stock nahi hai" in text or "sirf" in text


def test_billing_moves_value_to_outstanding_and_stock(client):
    say(client, "Lifebuoy 2 carton")
    say(client, "haan")
    oid = client.get("/api/orders").json()[0]["id"]
    client.get(f"/api/orders/{oid}/export.csv")
    s = main.store()
    assert s.retailer("r1")["outstanding"] == 18000 + 4320 and s.retailer("r1")["open"] == 0
    assert next(p for p in s.products() if p["sku"] == "LB125")["stock"] == 4000 - 144


def test_zero_and_huge_quantities_are_questioned(client):
    text, _ = say(client, "Lifebuoy 0 carton")
    assert "kitna chahiye" in text
    client.post("/api/chat/r1/reset")
    text, _ = say(client, "Colgate chhota 9999 carton", rid="r4")
    assert "9999 carton, sahi hai" in text


def test_csv_formula_injection_is_neutralised(client):
    main.store().db.products.update_one({"sku": "LB125"}, {"$set": {"name": '=HYPERLINK("http://x","y")'}})
    say(client, "Lifebuoy 2 carton")
    say(client, "haan")
    oid = client.get("/api/orders").json()[0]["id"]
    assert ",\"'=HYPERLINK" in client.get(f"/api/orders/{oid}/export.csv").text


def test_input_limits(client):
    assert client.post("/api/chat", json={"retailer_id": "r1", "text": "x" * 501}).status_code == 422
    big = client.post("/api/chat/audio", data={"retailer_id": "r1"}, files={"audio": ("a.webm", b"x" * 2_000_001)})
    assert big.status_code == 413


def test_stale_order_update_is_refused(client):
    say(client, "Gulabi tikki 3 packet")
    say(client, "haan")
    oid = client.get("/api/orders").json()[0]["id"]
    client.post(f"/api/orders/{oid}/lines/0/approve", json={"sku": "LX100"})
    assert client.post(f"/api/orders/{oid}/reject").status_code == 200
    r = client.post(f"/api/orders/{oid}/approve")
    assert r.status_code == 400


def test_spoken_pack_size_picks_the_pack(client):
    text, mode = say(client, "Saffola 5 litre 2 carton")
    assert mode == "confirm" and "Saffola Gold 5 L" in text  # no needless question
    client.post("/api/chat/r1/reset")
    text, mode = say(client, "saffola 2 carton")
    assert mode == "ask" and "Saffola Gold 1 L ya Saffola Active 1 L ya Saffola Gold 5 L" in text  # varieties: ask
    client.post("/api/chat/r1/reset")
    text, _ = say(client, "Saffola active 2 carton")
    assert "Saffola Active 1 L" in text                       # the more specific words win
    client.post("/api/chat/r1/reset")
    text, mode = say(client, "Aashirvaad atta 5 kg 10 packet")
    assert mode == "confirm" and "10 packet Aashirvaad Atta 5 kg" in text  # 5 kg is the pack, 10 the quantity


def test_desk_keeps_the_shops_own_words_and_language(client):
    say(client, "kadalai ennai 5 litre 2 dabba", rid="r6")
    say(client, "ஆமாம்", rid="r6")
    o = client.get("/api/orders").json()[0]
    assert o["lines"][0]["said"] and "tel" not in o["lines"][0]["said"]   # what the Tamil shop actually said
    assert 'Retailer confirmed ("ஆமாம்")' in o["audit"][0]["event"]
    receipt = [m for m in client.get("/api/chat/r6").json()["messages"] if m.get("receipt")]
    assert receipt and "kal" not in receipt[-1]["receipt"].get("delivery", "")


def test_edit_by_voice_change_quantity_and_remove_items(client):
    """While the order is open the shop can change a quantity or remove an item, in Tamil or Hinglish."""
    say(client, "Saffola Gold oru liter muppadhu packet, Surf 2 packet, Lifebuoy anju petti", rid="r6")
    say(client, "1 kg", rid="r6")
    text, _ = say(client, "Saffola Gold oru liter aimbadhu vendum", rid="r6")       # 30 -> 50, same item
    assert "50 பாக்கெட் Saffola Gold 1 L" in text or "₹21,720" in text
    text, _ = say(client, "Neenga irandavathu porulaa cancel pannunga", rid="r6")    # "cancel the second item"
    assert "Surf" not in text.split("நீக்கப்பட்டது")[-1]
    say(client, "Lifebuoy venda", rid="r6")                                          # "don't want Lifebuoy"
    say(client, "ஆமாம்", rid="r6")
    o = client.get("/api/orders").json()[0]
    assert [(ln["sku"], ln["qty"]) for ln in o["lines"]] == [("SG1L", 50)]

    say(client, "Lifebuoy 5 carton aur Surf 2 bade packet")
    replies = client.post("/api/chat", json={"retailer_id": "r1", "text": "Surf hatao"}).json()["replies"]
    assert "Surf Excel 1 kg hata diya" in replies[0]["text"]
    say(client, "Lifebuoy 8 carton")                                       # new quantity, Hinglish
    say(client, "haan")
    o = client.get("/api/orders").json()[0]
    assert [(ln["sku"], ln["qty"]) for ln in o["lines"]] == [("LB125", 8)]


def test_long_sentence_is_not_added_as_an_item(client):
    say(client, "Lifebuoy 5 carton")
    say(client, "badlo")
    text, _ = say(client, "aap ne jo likha hai woh mujhe samajh nahi aaya bhai")
    assert "naam aur quantity" in text


def test_variety_then_quantity_then_stock(client):
    """Brand only: ask the variety, then the quantity; more than stock: offer what's there; sold out: other varieties."""
    text, _ = say(client, "Saffola", rid="r6")
    assert "Saffola Gold 1 L" in text and "Saffola Active 1 L" in text and "Saffola Gold 5 L" in text
    say(client, "Saffola Gold 1 L", rid="r6")
    text, _ = say(client, "500", rid="r6")
    assert "300" in text                                    # only 300 in stock: asks before sending 300
    say(client, "ஆமாம்", rid="r6")
    say(client, "ஆமாம்", rid="r6")
    text, _ = say(client, "Saffola", rid="r6")              # second time: Gold 1 L is sold out
    assert "Saffola Gold 1 L" not in text and "Saffola Active 1 L" in text


def test_cart_add_more_less_and_remove(client):
    """Like a cart: add more, take some off, remove, add a new item, in Tamil and Hinglish."""
    say(client, "Saffola Gold 1 L anju petti, Surf 1 kg rendu packet", rid="r6")
    say(client, "Saffola innum moonu petti", rid="r6")            # 5 + 3
    say(client, "Surf oru packet kammi", rid="r6")                 # 2 - 1
    say(client, "Surf oru packet kammi", rid="r6")                 # 1 - 1: removed
    say(client, "aama", rid="r6")
    o = client.get("/api/orders").json()[0]
    assert [(ln["sku"], ln["qty"]) for ln in o["lines"]] == [("SG1L", 8)]

    say(client, "Lifebuoy 5 carton, Surf 2 bade packet")
    say(client, "Lifebuoy 3 carton aur add karo")
    say(client, "Lifebuoy 2 carton kam karo")
    say(client, "Surf 1 packet zyada")
    say(client, "haan")
    o = client.get("/api/orders").json()[0]
    assert sorted((ln["sku"], ln["qty"]) for ln in o["lines"]) == [("LB125", 6), ("SE1K", 3)]


def test_picking_a_variety_by_its_full_name(client):
    say(client, "Saffola", rid="r6")
    text, _ = say(client, "Saffola Gold 1 L", rid="r6")
    assert "Saffola Gold 1 L" in text and "Active" not in text
    client.post("/api/chat/r6/reset")
    say(client, "Saffola", rid="r6")
    text, _ = say(client, "Active", rid="r6")
    assert "Saffola Active 1 L" in text


def test_over_credit_fit_to_limit_and_quantity_only_edits(client):
    say(client, "Saffola Gold 1 L 300 packet", rid="r6")
    text, _ = say(client, "aama", rid="r6")                         # 300 is unusual: confirmed
    assert "லிமிட்டுக்குள்" in text                                 # over the limit: says so, and how to fit it
    text, _ = say(client, "Illa en credit limit-ku ullae anuppungal", rid="r6")
    assert "₹63,000" not in text and "அதிகம்" not in text         # cut down to fit the credit left
    say(client, "Saffola ondru littarai nootri aimbadhu quantityyaaga maaththungal", rid="r6")  # 150
    text, _ = say(client, "Ippodhu innoru noorai add seyyungal.", rid="r6")                      # +100
    assert "₹52,500" in text
    text, _ = say(client, "Surf neekku", rid="r6")                  # not in the order: says so
    assert "ஆர்டரில் இல்லை" in text
    say(client, "Oru porul mattumthaane irukkirathu adhai neekkungal.", rid="r6")  # the only item: removed
    assert client.get("/api/chat/r6").json()["messages"][-1]["text"].startswith("ஆர்டரில் எதுவும் இல்லை")


def test_hindi_script_cart_and_edge_cases(client):
    """Hindi script works like Hinglish; a bare number isn't an item; the same item twice in one message adds up;
    an ambiguous "Saffola hatao" asks which one."""
    say(client, "लाइफबॉय पांच कार्टन और सर्फ दो पैकेट", rid="r3")
    say(client, "1 kg", rid="r3")
    say(client, "दूसरा आइटम हटाओ", rid="r3")
    say(client, "लाइफबॉय दो कार्टन और जोड़ो", rid="r3")
    say(client, "हाँ", rid="r3")
    o = client.get("/api/orders").json()[0]
    assert [(ln["sku"], ln["qty"]) for ln in o["lines"]] == [("LB125", 7)]

    text, mode = say(client, "5")
    assert mode == "idle"                                         # "5" alone is not an order
    text, _ = say(client, "Lifebuoy 5 carton aur Lifebuoy 2 carton")
    assert "7 carton Lifebuoy" in text
    client.post("/api/chat/r1/reset")
    say(client, "Saffola Gold 1 L 2 carton aur Saffola Active 1 L 3 carton")
    text, mode = say(client, "Saffola hatao")
    assert mode == "badlo" and "Saffola Gold 1 L ya Saffola Active 1 L" in text


def test_remove_with_a_number_takes_that_many_off(client):
    say(client, "Saffola Active 1 L 189 packet", rid="r6")
    say(client, "aama", rid="r6")
    text, _ = say(client, "Apollo Active oru liter aimbadhu paakkettai neekkavum", rid="r6")   # "remove 50 packets"
    assert "139 பாக்கெட்" in text or "₹27,105" in text
    text, _ = say(client, "Limitukkulla anuppungalen", rid="r6")                                # already within: says so
    assert "₹27,105" in text


def test_reduce_to_a_number_and_add_another_item_in_one_breath(client):
    """Her real speech: "reduce TO 150", "add one more item: Lifebuoy 5 cartons", "only 50 Saffola, and one more item, Lifebuoy"."""
    say(client, "Saffola Active 1 L 189 packet", rid="r6")
    say(client, "aama", rid="r6")
    say(client, "Saffola active quantity kuraikkavum noottri aimbadhu paakkettaga kuraikkavum", rid="r6")
    say(client, "Oru item add panna vendum Lifebuoy soapum vendum aindhu cartoon box", rid="r6")
    say(client, "Ly Safola Active aimbadhu packet thaan vendum innum oru item vendum adhu Ly Boy soap", rid="r6")
    say(client, "aama", rid="r6")
    o = client.get("/api/orders").json()[0]
    assert sorted((ln["sku"], ln["qty"]) for ln in o["lines"]) == [("LB125", 5), ("SA1L", 50)]


def test_one_order_over_credit_and_an_item_runs_out_before_approval(client):
    """2 items, over the credit limit; one item runs out while the order waits; the shop takes the substitute in Tamil;
    a manager then approves the credit override."""
    say(client, "Saffola Active 1 L 150 packet, Lifebuoy anju petti", rid="r6")
    say(client, "aama", rid="r6")
    say(client, "aama", rid="r6")
    o = client.get("/api/orders").json()[0]
    assert o["status"] == "Needs review" and o["over_credit"]
    main.store().set_stock("LB125", 0)                                   # ran out after the order was placed
    assert client.post(f"/api/orders/{o['id']}/approve", json={"reason": "regular shop"}).json()["status"] == "Waiting for retailer"
    msg = client.get("/api/chat/r6").json()["messages"][-1]
    assert "Lifebuoy 125 g ஸ்டாக் தீர்ந்துவிட்டது" in msg["text"] and "Lux 100 g" in msg["text"]
    say(client, "aama, maathunga", rid="r6")
    o = client.get(f"/api/orders/{o['id']}").json()
    assert [ln["sku"] for ln in o["lines"]] == ["SA1L", "LX100"] and o["status"] == "Needs review"  # still over credit
    assert client.post(f"/api/orders/{o['id']}/approve", json={"reason": "regular shop"}).json()["status"] == "Ready for billing"
    assert "ஏற்கப்பட்டது" in client.get("/api/chat/r6").json()["messages"][-1]["text"]


def test_speech_spellings_lie_boy_innoaru_irubadhu(client):
    """As the speech recogniser wrote it: "Lie Boy", "Live boy", "Lyboy", "innoaru item", "irubadhu", "50-a"."""
    text, _ = say(client, "Saffola Act oru littaru enakku nootri aimbadhu packet podhum innoaru item vendum adhu Lifebuoy soap", rid="r6")
    assert text.startswith("Saffola Active 1 L: 150")              # names the item it is checking
    say(client, "aama", rid="r6")
    say(client, "Lyboy soap irubadhu petti", rid="r6")
    text, _ = say(client, "50-a neekkungal idhil.", rid="r6")        # a number but no item: asks which
    assert "நீக்க" in text
    say(client, "Live boy soapai neekkavum", rid="r6")
    say(client, "aama", rid="r6")
    o = client.get("/api/orders").json()[0]
    assert [(ln["sku"], ln["qty"]) for ln in o["lines"]] == [("SA1L", 150)]


def test_stock_to_zero_asks_the_shop_at_once_then_credit_approval(client):
    """Setting a product's stock to 0 asks shops with open orders straight away, not at approval;
    after the shop says yes, totals and credit are worked out again and the order waits for credit approval."""
    say(client, "Saffola Active 1 L 150 packet, Lifebuoy anju petti", rid="r6")
    say(client, "aama", rid="r6")
    say(client, "aama", rid="r6")
    o = client.get("/api/orders").json()[0]
    lb = main.store().product("LB125")
    body = {"name": lb["name"], "price": lb["price"], "stock": 0, "brand": lb.get("brand", ""), "category": lb.get("cat", ""),
            "pack_rank": lb.get("rank", 1), "per_carton": lb.get("per_carton", 72), "aliases": "|".join(lb.get("aliases", []))}
    r = client.put("/api/products/LB125", json=body).json()
    assert o["id"] in r["rechecked"]
    assert client.get(f"/api/orders/{o['id']}").json()["status"] == "Waiting for retailer"   # at once, before approval
    assert "Lux 100 g" in client.get("/api/chat/r6").json()["messages"][-1]["text"]
    say(client, "aama, maathunga", rid="r6")
    o = client.get(f"/api/orders/{o['id']}").json()
    assert o["status"] == "Needs review" and o["reason"] == "Credit limit exceeded" and o["total"] == 41490
    assert client.post(f"/api/orders/{o['id']}/approve", json={"reason": "pays on time"}).json()["status"] == "Ready for billing"
