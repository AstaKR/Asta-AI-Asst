"""Worker configuration from environment variables (.env at repo root)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def _bool(name: str, default: bool) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def _float(name: str, default: float) -> float:
    return float(os.environ.get(name, default))


def _pace(name: str) -> float:
    """Speaking speed, kept in the range the voice model accepts; a bad value means normal speed."""
    try:
        return min(2.0, max(0.5, float(os.environ.get(name, 1.0))))
    except ValueError:
        return 1.0


@dataclass(frozen=True)
class SarvamConfig:
    api_key: str
    stt_api: str = "realtime"  # realtime | legacy
    stt_model: str = "saaras:v3-realtime"
    stt_stream_type: str = "balanced"
    stt_silence_ms: int = 500
    translate_model: str = "mayura:v1"
    translate_mode: str = ""  # empty = provider default
    tts_model: str = "bulbul:v3"
    tts_mode: str = "rest"  # rest | stream
    tts_sample_rate: int = 24000
    tts_pace: float = 1.0  # 1.0 = normal; a little higher shortens every translated sentence
    default_speaker: str = "shubh"
    timeout: float = 10.0
    base_url: str = "https://api.sarvam.ai"
    ws_base_url: str = "wss://api.sarvam.ai"


@dataclass(frozen=True)
class WorkerConfig:
    agent_name: str
    translation_enabled: bool
    provider: str
    backend_url: str
    worker_secret: str
    report_interval_s: float
    local_gate: bool
    gate_threshold_dbfs: float
    interrupt_on_listener_speech: bool
    max_pending_utterances: int
    echo_guard_window_s: float
    echo_guard_similarity: float
    phone_default_language: str
    phone_announcement: bool
    noise_filter: str
    sarvam: SarvamConfig
    stt_engine: str = "sarvam"  # sarvam | tinyasr; the administrator's choice replaces it when a call starts
    tinyasr_dir: str = ""
    tinyasr_silence_ms: int = 700  # a shorter pause splits sentences more often, and TinyASR then hears more words wrong


def load_config() -> WorkerConfig:
    return WorkerConfig(
        agent_name=os.environ.get("AGENT_NAME", "call-translator"),
        translation_enabled=_bool("TRANSLATION_ENABLED", True),
        provider=os.environ.get("SPEECH_PROVIDER", "sarvam"),
        backend_url=os.environ.get("BACKEND_INTERNAL_URL", "http://127.0.0.1:8000").rstrip("/"),
        worker_secret=os.environ.get("WORKER_SHARED_SECRET", ""),
        report_interval_s=_float("USAGE_REPORT_INTERVAL_SECONDS", 15),
        local_gate=_bool("LOCAL_SPEECH_GATE", True),
        gate_threshold_dbfs=_float("LOCAL_SPEECH_GATE_DBFS", -45),
        interrupt_on_listener_speech=_bool("INTERRUPT_ON_LISTENER_SPEECH", False),
        max_pending_utterances=_int("MAX_PENDING_UTTERANCES", 2),
        echo_guard_window_s=_float("ECHO_GUARD_WINDOW_SECONDS", 12),
        echo_guard_similarity=_float("ECHO_GUARD_SIMILARITY", 0.75),
        phone_default_language=os.environ.get("PHONE_DEFAULT_LANGUAGE", "hi-IN"),
        phone_announcement=_bool("PHONE_ANNOUNCEMENT", True),
        noise_filter=os.environ.get("NOISE_FILTER", "off").strip().lower() or "off",
        sarvam=SarvamConfig(
            api_key=os.environ.get("SARVAM_API_KEY", "").strip(),
            stt_api=os.environ.get("SARVAM_STT_API", "realtime"),
            stt_model=os.environ.get("SARVAM_STT_MODEL", "saaras:v3-realtime"),
            stt_stream_type=os.environ.get("SARVAM_STT_STREAM_TYPE", "balanced"),
            stt_silence_ms=_int("SARVAM_STT_SILENCE_MS", 500),
            translate_model=os.environ.get("SARVAM_TRANSLATE_MODEL", "mayura:v1"),
            translate_mode=os.environ.get("SARVAM_TRANSLATE_MODE", ""),
            tts_model=os.environ.get("SARVAM_TTS_MODEL", "bulbul:v3"),
            tts_mode=os.environ.get("SARVAM_TTS_MODE", "rest"),
            tts_sample_rate=_int("SARVAM_TTS_SAMPLE_RATE", 24000),
            tts_pace=_pace("SARVAM_TTS_PACE"),
            default_speaker=os.environ.get("SARVAM_DEFAULT_SPEAKER", "shubh"),
            timeout=_float("PROVIDER_TIMEOUT_SECONDS", 10),
        ),
        stt_engine=os.environ.get("CALL_STT_ENGINE", "").strip() or "tinyasr",
        tinyasr_silence_ms=max(300, _int("TINYASR_SILENCE_MS", 700)),
        tinyasr_dir=os.environ.get("TINYASR_DIR", "").strip() or str(Path(__file__).resolve().parent.parent / "tools" / "tinyasr"),
    )


# Played to phone-line callers before translation starts (AI-processing notice).
# Native-speaker review recommended before production use.
PHONE_ANNOUNCEMENTS = {
    "hi-IN": "नमस्ते। यह कॉल एआई अनुवाद की मदद से हो रही है। कृपया बोलने के बाद थोड़ा रुकें।",
    "ta-IN": "வணக்கம். இந்த அழைப்பு செயற்கை நுண்ணறிவு மொழிபெயர்ப்பு உதவியுடன் நடைபெறுகிறது. பேசிய பிறகு சற்று நிறுத்துங்கள்.",
    "en-IN": "Hello. This call uses AI translation. Please pause briefly after you speak.",
    "te-IN": "నమస్కారం. ఈ కాల్ ఏఐ అనువాదం సహాయంతో జరుగుతోంది. మాట్లాడిన తర్వాత కొంచెం ఆగండి.",
    "ml-IN": "നമസ്കാരം. ഈ കോൾ എഐ വിവർത്തനത്തിന്റെ സഹായത്തോടെയാണ് നടക്കുന്നത്. സംസാരിച്ച ശേഷം അല്പം നിർത്തുക.",
    "kn-IN": "ನಮಸ್ಕಾರ. ಈ ಕರೆ ಎಐ ಅನುವಾದದ ಸಹಾಯದಿಂದ ನಡೆಯುತ್ತಿದೆ. ಮಾತನಾಡಿದ ನಂತರ ಸ್ವಲ್ಪ ನಿಲ್ಲಿಸಿ.",
    "bn-IN": "নমস্কার। এই কল এআই অনুবাদের সাহায্যে হচ্ছে। কথা বলার পর একটু থামুন।",
    "mr-IN": "नमस्कार. हा कॉल एआय भाषांतराच्या मदतीने होत आहे. बोलल्यानंतर कृपया थोडे थांबा.",
    "gu-IN": "નમસ્તે. આ કૉલ એઆઈ અનુવાદની મદદથી થઈ રહ્યો છે. બોલ્યા પછી કૃપા કરીને થોડું થોભો.",
    "pa-IN": "ਸਤ ਸ੍ਰੀ ਅਕਾਲ। ਇਹ ਕਾਲ ਏਆਈ ਅਨੁਵਾਦ ਦੀ ਮਦਦ ਨਾਲ ਹੋ ਰਹੀ ਹੈ। ਬੋਲਣ ਤੋਂ ਬਾਅਦ ਕਿਰਪਾ ਕਰਕੇ ਥੋੜ੍ਹਾ ਰੁਕੋ।",
    "od-IN": "ନମସ୍କାର। ଏହି କଲ୍ ଏଆଇ ଅନୁବାଦ ସାହାଯ୍ୟରେ ହେଉଛି। କହିବା ପରେ ଦୟାକରି ଟିକିଏ ରୁହନ୍ତୁ।",
}


async def with_backend_keys(cfg: WorkerConfig, http=None) -> WorkerConfig:
    """Use the Sarvam key and speech engine an admin set in the web app (GET /api/internal/provider-keys/), else the env.

    Fetched per call so a change applies to the next call without restarting the worker.
    """
    import dataclasses
    import logging

    import httpx

    if not cfg.worker_secret:
        return cfg
    try:
        client = http or httpx.AsyncClient(base_url=cfg.backend_url, timeout=3.0)
        try:
            resp = await client.get("/api/internal/provider-keys/", headers={"X-Worker-Secret": cfg.worker_secret})
        finally:
            if http is None:
                await client.aclose()
        found = resp.json() if resp.status_code == 200 else {}
        key = (found.get("sarvam_api_key") or "").strip() or cfg.sarvam.api_key
        engine = found.get("stt_engine") or cfg.stt_engine
    except Exception as exc:  # backend unreachable: keep the env key
        logging.getLogger(__name__).warning("could not fetch provider keys from backend: %s", exc.__class__.__name__)
        return cfg
    return dataclasses.replace(cfg, stt_engine=engine, sarvam=dataclasses.replace(cfg.sarvam, api_key=key))
