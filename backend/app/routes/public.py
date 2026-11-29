"""Health, app status and staff login."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from .. import security
from ..config import settings
from ..deps import LOGIN_LIMIT, store

router = APIRouter(prefix="/api")


@router.get("/health")
def health():
    return {"ok": True}


@router.get("/status")
def status():
    notes = []
    if not settings.ai_enabled:
        notes.append("AI key not set: using the rules engine (add GROQ_API_KEY to enable AI)")
    if not settings.stt_provider:
        notes.append("Speech key not set: using the browser's speech recognition (add SARVAM_API_KEY for Indian-language speech)")
    return {"ai": settings.ai_enabled, "speech_server": bool(settings.stt_provider), "voice_server": bool(settings.tts_provider),
            "providers": {"interpretation": "Groq LLM" if settings.ai_enabled else "Rules engine",
                          "translation": "Sarvam" if settings.sarvam_api_key else "Built-in templates",
                          "speech_to_text": settings.stt_provider or "Browser", "voice": settings.tts_provider or "Browser"},
            "message": " · ".join(notes) or None, "distributor": store().distributor(),
            "operator_login": bool(settings.operator_password), "demo_mode": settings.demo_mode}


class LoginIn(BaseModel):
    password: str = Field(min_length=1, max_length=200)


@router.post("/login", dependencies=[LOGIN_LIMIT])
def login(body: LoginIn):
    """Exchange the desk password for a session pass (valid 12 hours)."""
    return security.login(body.password)
