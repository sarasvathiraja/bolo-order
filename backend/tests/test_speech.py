"""Speech-to-text: Sarvam first, Groq if Sarvam fails, and a clear message when nothing was heard."""
import httpx
import pytest

from app import ai, main
from app.config import settings


class _Store:
    def language(self, rid):
        return "ta"

    def log_usage(self, *a):
        pass


def _err():
    req = httpx.Request("POST", "https://x")
    return httpx.HTTPStatusError("bad", request=req, response=httpx.Response(400, request=req, text="audio too short"))


@pytest.fixture
def keys(monkeypatch):
    monkeypatch.setattr(settings, "sarvam_api_key", "s")
    monkeypatch.setattr(settings, "groq_api_key", "g")
    monkeypatch.setattr(ai.budget, "take", lambda: None)


def test_groq_takes_over_when_sarvam_fails(keys, monkeypatch):
    monkeypatch.setattr(ai, "_sarvam_stt", lambda *a: (_ for _ in ()).throw(_err()))
    monkeypatch.setattr(ai, "_groq_stt", lambda *a: "sivappu soap 3 petti")
    assert ai.transcribe(_Store(), "r6", b"x", "note.webm", 3) == "sivappu soap 3 petti"


def test_nothing_heard_when_both_reject_or_return_empty(keys, monkeypatch):
    monkeypatch.setattr(ai, "_sarvam_stt", lambda *a: "")
    monkeypatch.setattr(ai, "_groq_stt", lambda *a: (_ for _ in ()).throw(_err()))
    with pytest.raises(ai.NothingHeard):
        ai.transcribe(_Store(), "r6", b"x", "note.webm", 0.5)


def test_route_says_how_to_use_the_mic(keys, monkeypatch):
    from fastapi.testclient import TestClient
    main.store().reset()
    monkeypatch.setattr(ai, "_sarvam_stt", lambda *a: "")
    monkeypatch.setattr(ai, "_groq_stt", lambda *a: "")
    r = TestClient(main.app).post("/api/chat/audio", data={"retailer_id": "r6", "seconds": "1"},
                                  files={"audio": ("note.webm", b"x", "audio/webm")})
    assert r.status_code == 422 and "Hold the mic" in r.json()["detail"]


def test_number_word_at_the_end_is_the_quantity():
    from app import engine, lang
    for said in ("Saffola ennai moonu", "Saffola ennai moonu anuppunga", "Saffola teen bhej do"):
        line = engine.parse_segment(engine.split_items(lang.to_hinglish(said))[0])
        assert line["qty"] == 3, said
    # "bhej do" is "send", not the number two
    assert engine.parse_segment("Surf bhej do")["qty"] is None


def test_spoken_pack_answer_and_no_zero_rupee_text(fresh_store):
    from fastapi.testclient import TestClient
    from app.main import app
    from tests.test_flow import say
    client = TestClient(app)
    say(client, "kadalai ennai 2 dabba", rid="r6")
    text, mode = say(client, "Oru liter rendu packet", rid="r6")   # "one litre" by voice picks the 1 L pack
    assert mode == "confirm" and "Gold Winner Groundnut Oil 1 L" in text
    client.post("/api/chat/r6/reset")
    text, _ = say(client, "Gulabi tikki 3 packet")                  # only a name the distributor must check
    assert "₹0" not in text
    msgs = client.post("/api/chat", json={"retailer_id": "r1", "text": "haan"}).json()
    assert all("₹0" not in m.get("text", "") for m in msgs["replies"])
