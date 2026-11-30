"""Retailer side: the voice chat (a web stand-in for WhatsApp)."""
import io
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .. import ai, conversation, orders
from ..config import settings
from ..deps import CHAT_LIMIT, RETAILER, VOICE_LIMIT, retailer_or_404, store

router = APIRouter(prefix="/api", dependencies=[RETAILER])
MAX_AUDIO_BYTES = 2_000_000  # about 30 s of compressed voice; Sarvam's sync API also caps at 30 s


class ChatIn(BaseModel):
    retailer_id: str = Field(max_length=40)
    text: str = Field(max_length=500)  # a voice note is a few sentences; this caps cost and abuse
    voice: bool = False


class LangIn(BaseModel):
    lang: str = Field(pattern="^(hinglish|hi|ta)$")


class SpeakIn(BaseModel):
    retailer_id: str = Field(max_length=40)
    text: str = Field(max_length=1500)


@router.get("/retailers")
def retailers():
    """For the 'Chatting as' picker: names only, no balances."""
    rs = sorted(store().retailers(), key=lambda r: r["id"] != settings.first_shop)  # the demo shop first
    return [{"id": r["id"], "name": r["name"]} for r in rs]


@router.get("/chat/{rid}")
def history(rid: str):
    retailer_or_404(rid)
    s = store()
    return {"messages": s.messages(rid), "mode": s.conversation(rid)["mode"], "lang": s.language(rid)}


@router.post("/chat", dependencies=[CHAT_LIMIT])
def chat(body: ChatIn):
    retailer_or_404(body.retailer_id)
    s = store()
    replies = conversation.handle(s, body.retailer_id, body.text, body.voice, ai.interpret(s))
    return {"replies": replies, "mode": s.conversation(body.retailer_id)["mode"]}


@router.post("/chat/audio", dependencies=[VOICE_LIMIT])
async def chat_audio(retailer_id: Annotated[str, Form(max_length=40)], audio: Annotated[UploadFile, File()],
                     seconds: Annotated[float, Form(ge=0, le=120)] = 0):
    data = await audio.read(MAX_AUDIO_BYTES + 1)
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "Voice note too long. Please keep it under about 30 seconds.")
    retailer_or_404(retailer_id)
    try:
        text = ai.transcribe(store(), retailer_id, data, audio.filename or "note.webm", seconds)
    except KeyError:
        raise HTTPException(400, "Speech key not set. The browser mic, a sample voice note or typing still work.") from None
    except ai.BudgetExceeded:
        raise HTTPException(429, "Today's voice limit is used up. Please type, or use the browser mic.") from None
    except ai.NothingHeard:
        raise HTTPException(422, "Couldn't hear that clearly. Hold the mic, speak close to the phone, then let go.") from None
    except Exception as e:
        ai.log.exception("speech-to-text failed")
        raise HTTPException(502, "Speech service unavailable. Please type or use a sample voice note.") from e
    return {"transcript": text}


@router.post("/tts", dependencies=[VOICE_LIMIT])
def tts(body: SpeakIn):
    retailer_or_404(body.retailer_id)
    try:
        return {"audio": ai.speak(store(), body.retailer_id, body.text), "format": "wav"}
    except KeyError:
        raise HTTPException(400, "Voice key not set. The browser voice is used instead.") from None
    except ai.BudgetExceeded:
        raise HTTPException(429, "Today's voice limit is used up. The browser voice is used instead.") from None
    except Exception as e:
        ai.log.exception("text-to-speech failed")
        raise HTTPException(502, "Voice service unavailable. The browser voice is used instead.") from e


@router.post("/chat/{rid}/lang")
def set_lang(rid: str, body: LangIn):
    """The retailer's reply language: Hinglish, हिंदी or தமிழ். New replies use it."""
    retailer_or_404(rid)
    conversation.set_language(store(), rid, body.lang)
    return {"lang": body.lang}


@router.post("/chat/{rid}/reset")
def reset_chat(rid: str):
    """Start a fresh order (used by the sample voice notes)."""
    retailer_or_404(rid)
    s = store()
    c = s.conversation(rid)
    c.update(mode="idle", draft=None, q=None)
    s.save_conversation(c)
    return {"ok": True}


@router.get("/retailers/{rid}/upi-qr.svg")
def upi_qr(rid: str):
    """QR of the retailer's UPI pay link, so it can be scanned from a laptop screen."""
    import segno
    pay = orders.upi_pay(store(), retailer_or_404(rid))
    if not pay:
        raise HTTPException(404, "Nothing to pay")
    buf = io.BytesIO()
    segno.make(pay["link"], error="m").save(buf, kind="svg", scale=4, border=2)
    return Response(buf.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "no-store"})
