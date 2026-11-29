"""Health, app status and staff login."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from .. import home, staff
from ..config import settings
from ..deps import LOGIN_LIMIT, STAFF, store
from ..security import ALL_PERMS, PERMS, ROLE_NAME, ROLE_NOTE, TABS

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
    username: str = Field(default="owner", max_length=40)
    password: str = Field(min_length=1, max_length=200)


@router.post("/login", dependencies=[LOGIN_LIMIT])
def login(body: LoginIn):
    """Exchange a staff username and password for a session pass naming them and their role (valid 12 hours)."""
    return staff.login(store(), body.username, body.password)


@router.get("/me")
def me(user: dict = STAFF):
    """Who is signed in at the order desk, and what their role allows. In demo mode, the sample accounts to try."""
    demo = [{"username": u, "name": n, "role": r} for u, n, r in staff.DEMO_STAFF] if settings.demo_mode else []
    role = user["role"]
    return {**user, "role_name": ROLE_NAME[role], "can": ROLE_NOTE[role], "tabs": TABS[role],
            "perms": {p: p in PERMS[role] for p in ALL_PERMS}, "demo_accounts": demo,
            "demo_password": staff.DEMO_PASSWORD if settings.demo_mode else None}


@router.get("/home")
def today(user: dict = STAFF):
    """The signed-in person's "Today" screen, built around their role."""
    return home.build(store(), user)
