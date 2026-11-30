"""Tamil and Hindi: input understood, replies translated, buttons round-trip, new retailer-side features."""
from fastapi.testclient import TestClient

from app import lang, main
from app.engine import norm


def client():
    main.store().reset()
    return TestClient(main.app)


def say(c, text, rid="r6"):
    r = c.post("/api/chat", json={"retailer_id": rid, "text": text})
    assert r.status_code == 200, r.text
    return r.json()["replies"]


def test_tanglish_and_tamil_words_map_to_engine_words():
    assert norm("pathu petti sivappu soappu anuppunga") == "das petti laal sabun bhej do"
    assert norm("லைஃப்பாய் பத்து பெட்டி") == "lifebuoy das petti"
    assert lang.detect("ரெண்டு பெட்டி") == "ta" and lang.detect("rendu petti surf") == "ta"
    assert lang.detect("laal sabun 5 carton") is None and lang.detect("लाल साबुन") == "hi"


def test_tamil_retailer_orders_in_tanglish_and_gets_tamil_replies():
    c = client()
    rep = say(c, "Lifebuoy pathu petti, Surf periya rendu packet")
    last = rep[-1]
    assert "மொத்தம்" in last["text"] and "அனுப்பட்டுமா" in last["text"]
    assert last["buttons"] == ["ஆமாம்", "மாற்று"] and last["lang"] == "ta"
    assert "இலவசம்" in last["text"]  # 10 cartons: the 10+1 scheme applies
    rep = say(c, "ஆமாம்")  # the translated button is understood
    assert "உறுதி" in rep[-1]["text"] and "டெலிவரி" in rep[-1]["text"]
    o = c.get("/api/orders").json()[0]
    free = [ln for ln in o["lines"] if ln.get("free")]
    assert free and free[0]["qty"] == 1 and o["total"] == 10 * 72 * 30 + 2 * 210


def test_tamil_script_order():
    c = client()
    rep = say(c, "லைஃப்பாய் மூணு பெட்டி மற்றும் டாடா உப்பு ரெண்டு பெட்டி")
    assert "2 பொருள்" in rep[-1]["text"]


def test_language_switch_by_voice_and_api():
    c = client()
    rep = say(c, "hindi mein baat karo")
    assert rep[-1]["text"].startswith("ठीक है") and c.get("/api/chat/r6").json()["lang"] == "hi"  # Hindi = Hindi script
    rep = say(c, "hinglish mein baat karo")
    assert rep[-1]["text"].startswith("Theek hai") and c.get("/api/chat/r6").json()["lang"] == "hinglish"
    assert c.post("/api/chat/r1/lang", json={"lang": "hi"}).json()["lang"] == "hi"
    rep = say(c, "balance kitna hai", rid="r1")
    assert "बकाया" in rep[-1]["text"]
    assert c.post("/api/chat/r1/lang", json={"lang": "fr"}).status_code == 422


def test_scheme_offer_when_close():
    c = client()
    rep = say(c, "Lifebuoy 9 carton", rid="r1")
    assert "Offer: 10 carton par 1 carton free" in rep[-1]["text"]


def test_retailer_cancels_and_edits_unbilled_order():
    c = client()
    say(c, "Lux 2 carton", rid="r1")
    say(c, "haan", rid="r1")
    rep = say(c, "order cancel karo", rid="r1")
    assert "cancel kar diya" in rep[-1]["text"]
    assert c.get("/api/orders").json()[0]["status"] == "Cancelled by retailer"
    say(c, "Lux 2 carton", rid="r1")
    say(c, "haan", rid="r1")
    rep = say(c, "order badalna hai", rid="r1")
    assert "khol diya" in rep[-1]["text"]
    say(c, "Lux 3 carton", rid="r1")
    rep = say(c, "haan", rid="r1")
    assert "confirm" in rep[-1]["text"]
    os_ = c.get("/api/orders").json()
    assert [o["status"] for o in os_[:2]] == ["Ready for billing", "Cancelled by retailer"]
    assert os_[0]["lines"][0]["qty"] == 3


def test_history_and_nudge():
    c = client()
    say(c, "Lux 2 carton", rid="r1")
    say(c, "haan", rid="r1")
    rep = say(c, "mere orders", rid="r1")
    assert "BO-1001" in rep[-1]["text"]
    r = c.post("/api/retailers/r6/nudge")
    assert r.status_code == 200 and r.json()["link"].startswith("https://wa.me/?text=%E0%AE")  # Tamil text, URL-encoded
    w = c.get("/api/retailers/r1/whatsapp").json()
    assert "BO-1001" in w["text"] and w["link"].startswith("https://wa.me/")
    m = c.get("/api/chat/r6").json()["messages"][-1]
    assert m["text"].startswith("வணக்கம்") and m["buttons"] == ["கடந்த முறை போலவே அனுப்புங்கள்"]
    rep = say(c, m["buttons"][0])
    assert "அனுப்பட்டுமா" in rep[-1]["text"]


def test_every_template_translates():
    """No Hinglish template sentence is left untranslated in Tamil."""
    samples = ["Order khaali hai. Kya bhejna hai?", "Kitna? Number boliye.", "Maaf kijiye, phir se boliye?",
               "Lux 100 g kitna chahiye?", "Aapka bakaya ₹18,000 hai. Credit limit ₹60,000 hai, toh abhi ₹42,000 tak ka order bhej sakte hain.",
               "✅ Order BO-1001 confirm. 3 item · ₹12,870. Delivery kal (28 Nov). Dhanyavaad!"]
    for s in samples:
        out = lang.tr(s, "ta")
        assert out != s and not any(w in out for w in ("hai", "boliye", "kijiye", "Kitna")), out


def test_unlisted_tamil_brand_spelling_matches_by_sound():
    c = client()
    rep = say(c, "கோல்கேட்டு ரெண்டு பெட்டி ஹார்ப்பிக் மூணு பாக்கெட்")  # spellings not in the word list, no "and"
    assert rep[-1]["text"].startswith("Colgate எந்த பேக்")
    rep = say(c, "100 g")
    assert [r["name"] for r in rep[-1]["card"]["rows"]] == ["Colgate 100 g", "Harpic 500 ml"]


def test_translation_never_lets_a_model_change_money_or_ids(monkeypatch):
    from app import ai
    monkeypatch.setattr(ai.settings, "sarvam_api_key", "test-key")
    ai._cache.clear()
    calls = []

    def respond(text):
        class R:
            status_code = 200
            def raise_for_status(self): pass
            def json(self): return {"translated_text": text}
        return R()

    # 1. Standard replies use the checked templates: no model call, exact amounts.
    monkeypatch.setattr(ai.httpx, "post", lambda url, **kw: calls.append(kw) or respond("x"))
    out = ai.translate_reply("Aapka bakaya ₹18,000 hai.", "ta")
    assert out == "உங்கள் நிலுவை ₹18,000." and calls == []

    # 2. Text without a template goes to Sarvam with amounts and IDs locked, then restored.
    def good(url, **kw):
        calls.append(kw["json"]["input"])
        return respond("கடை நாளை மூடப்படும், ஆர்டர் [0] மொத்தம் [1].")
    monkeypatch.setattr(ai.httpx, "post", good)
    out = ai.translate_reply("Kal dukaan band rahegi, order BO-1001 ka total ₹12,870 hai.", "ta")
    assert calls[-1] == "Kal dukaan band rahegi, order [0] ka total [1] hai."
    assert out == "கடை நாளை மூடப்படும், ஆர்டர் BO-1001 மொத்தம் ₹12,870."

    # 3. If the model changes or drops a locked value, its output is thrown away.
    ai._cache.clear()
    monkeypatch.setattr(ai.httpx, "post", lambda url, **kw: respond("மொத்தம் £12.870"))
    out = ai.translate_reply("Kal dukaan band rahegi, order BO-1001 ka total ₹12,870 hai.", "ta")
    assert "£" not in out and "₹12,870" in out and "BO-1001" in out

    # 4. Sarvam down: still answered.
    ai._cache.clear()
    def down(url, **kw):
        raise ai.httpx.ConnectError("down")
    monkeypatch.setattr(ai.httpx, "post", down)
    assert "₹12,870" in ai.translate_reply("Kal dukaan band rahegi, order BO-1001 ka total ₹12,870 hai.", "ta")


def test_tamil_read_back_shows_the_retailers_own_words():
    from app import lang
    assert lang.original_phrase("லைஃப்பாய் சோப் 10 பெட்டி", "lifebuoy choop") == "லைஃப்பாய் சோப்"
    assert lang.original_phrase("sivappu soap 5 petti", "laal soap") == "sivappu soap"
    assert lang.original_phrase("Lifebuoy 2 carton", "something else") == "something else"  # no match: unchanged


def test_substitute_question_with_price_change_translates():
    for diff, ta, hi in (("₹1,440 zyada", "₹1,440 அதிகம்", "₹1,440 ज़्यादा"), ("₹200 kam", "₹200 குறைவு", "₹200 कम"),
                         ("same price", "அதே விலை", "वही दाम")):
        text = f"Order BO-1001: Lifebuoy 125 g ka stock khatam ho gaya. Uski jagah 5 carton Lux 100 g (₹12,240, {diff}) bhej dein? Haan ya nahi?"
        assert ta in lang.tr(text, "ta") and "Haan" not in lang.tr(text, "ta")
        assert hi in lang.tr(text, "hi")


def test_tamil_clarifying_question_uses_the_retailers_own_words():
    c = client()
    q = say(c, "sivappu soap 3 petti", rid="r6")[-1]["text"]
    assert q.startswith("Sivappu soap:") and "Laal" not in q  # Tanglish as said, not the engine's "laal soap"
    c.post("/api/chat/r6/reset")
    q = say(c, "எண்ணெய் 10 டப்பா", rid="r6")[-1]["text"]
    assert q.startswith("எண்ணெய்:") and "Tel" not in q  # Tamil script kept, still translated around it


def test_ai_yes_no_question_translates():
    from app import lang
    q = '"gulabi tikki" matlab Lux 100 g? Haan ya nahi?'
    ta, hi = lang.tr(q, "ta"), lang.tr(q, "hi")
    assert "என்றால் Lux 100 g தானா?" in ta and "matlab" not in ta and "Haan" not in ta
    assert "मतलब Lux 100 g?" in hi and "Haan" not in hi
