"""Settings from environment variables. Every key is optional: with none set,
the app runs fully on the rules engine and says "key not set"."""
import os
from dataclasses import dataclass


def _f(name, default):
    try:
        return float(os.getenv(name, default))
    except ValueError:
        return float(default)


@dataclass
class Settings:
    mongo_url: str = os.getenv("MONGO_URL", "mongodb://localhost:27017")
    groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
    # llama-3.3-70b-versatile was shut down by Groq on 16 Aug 2026; gpt-oss-120b is its recommended replacement
    groq_model: str = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    groq_stt_model: str = os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo")
    ai_timeout_s: float = _f("AI_TIMEOUT_SECONDS", 12)
    # Sarvam (Indian-language speech). Optional: speech-to-text and a natural Hindi voice.
    sarvam_api_key: str = os.getenv("SARVAM_API_KEY", "").strip()
    sarvam_stt_model: str = os.getenv("SARVAM_STT_MODEL", "saaras:v3")
    # "translit" returns Hinglish in Latin script, which suits both the AI and the rules engine
    sarvam_stt_mode: str = os.getenv("SARVAM_STT_MODE", "translit")
    sarvam_tts_model: str = os.getenv("SARVAM_TTS_MODEL", "bulbul:v3")
    sarvam_speaker: str = os.getenv("SARVAM_SPEAKER", "shubh")
    sarvam_translate_model: str = os.getenv("SARVAM_TRANSLATE_MODEL", "mayura:v1")
    # Assumed unit costs in rupees, used only for the cost-per-order estimate.
    # Set them to your actual rates; free tiers make the real cost zero at demo volume.
    cost_ai_call: float = _f("COST_AI_CALL_INR", 0.10)
    cost_stt_minute: float = _f("COST_STT_MINUTE_INR", 0.50)  # Sarvam list price: Rs 30 per hour
    cost_tts_10k_chars: float = _f("COST_TTS_10K_CHARS_INR", 30)  # Sarvam Bulbul v3 list price
    cost_message: float = _f("COST_MESSAGE_INR", 0.12)
    # Assumed time an order desk spends decoding and typing one voice-note order.
    minutes_per_manual_order: float = _f("MINUTES_PER_MANUAL_ORDER", 4)
    # Demo conveniences (sample data reset). Set DEMO_MODE=false for a real deployment.
    demo_mode: bool = os.getenv("DEMO_MODE", "true").lower() != "false"
    first_shop: str = os.getenv("DEMO_FIRST_SHOP", "r6")  # the shop listed first in the demo (Murugan Stores)
    # Order desk login. Unset + DEMO_MODE: open for the demo. Unset + DEMO_MODE=false: refused.
    # (OPERATOR_TOKEN is the older name and still works.)
    operator_password: str = (os.getenv("OPERATOR_PASSWORD") or os.getenv("OPERATOR_TOKEN", "")).strip()
    # Signs login sessions; set it to keep staff logged in across restarts. Random per start if unset.
    session_secret: str = os.getenv("SESSION_SECRET", "").strip()
    # Requests per minute per client
    rate_chat: int = int(_f("RATE_CHAT_PER_MIN", 30))
    rate_voice: int = int(_f("RATE_VOICE_PER_MIN", 20))
    # Paid AI calls (LLM, speech, voice, translation) per day across all users; 0 = no cap.
    # Past it, the free paths take over: rules engine, built-in templates, the browser's own voice.
    ai_daily_limit: int = int(_f("AI_DAILY_LIMIT", 2000))
    # Behind a reverse proxy or load balancer, read the client IP from X-Forwarded-For (only then).
    trust_proxy: bool = os.getenv("TRUST_PROXY", "false").lower() == "true"

    @property
    def ai_enabled(self):
        return bool(self.groq_api_key)

    @property
    def stt_provider(self):
        return "Sarvam" if self.sarvam_api_key else ("Groq Whisper" if self.groq_api_key else None)

    @property
    def tts_provider(self):
        return "Sarvam" if self.sarvam_api_key else None


settings = Settings()
