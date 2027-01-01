"""Routes each AI job (translate / speech-to-text / text-to-speech) to its engine.

Translation and voice: Sarvam (cloud, paid). Speech-to-text: Sarvam or TinyASR (free, on this server), one at a time:
the administrator's choice, else STT_ENGINE. Calls have their own choice ("call_stt", else CALL_STT_ENGINE), which
the call worker asks for when a call starts. If the chosen one fails the user sees an error; the other never steps in.
"""

from __future__ import annotations

from django.conf import settings

from meetings.errors import ProviderNotConfigured

from . import secrets, tinyasr

ENGINES = {"translate": ("sarvam",), "stt": ("sarvam", "tinyasr"), "call_stt": ("sarvam", "tinyasr"), "tts": ("sarvam",)}


def chosen(kind: str) -> str | None:
    from .models import EngineChoice

    engine = EngineChoice.objects.filter(kind=kind).values_list("engine", flat=True).first()
    return engine if engine in ENGINES[kind] else None


def engine_for(kind: str) -> str:
    if kind in ("stt", "call_stt") and (picked := chosen(kind)):
        return picked
    engine = {"translate": settings.TRANSLATE_ENGINE, "stt": settings.STT_ENGINE, "call_stt": settings.CALL_STT_ENGINE, "tts": settings.TTS_ENGINE}[kind]
    if engine not in ENGINES[kind]:
        raise ProviderNotConfigured(f"Unknown {kind} engine {engine!r} (use {' or '.join(ENGINES[kind])}).")
    return engine


class Engines:
    """Same methods as SarvamClient; each call goes to the engine configured for that job."""

    def __init__(self, *, translate: str | None = None, stt: str | None = None, tts: str | None = None, clients: dict | None = None):
        self.names = {"translate": translate or engine_for("translate"), "stt": stt or engine_for("stt"), "tts": tts or engine_for("tts")}
        self._clients = dict(clients or {})

    def _client(self, kind: str):
        name = self.names[kind]
        if name not in self._clients:
            if name == "tinyasr":
                self._clients[name] = tinyasr.TinyASRClient()
            else:
                from meetings.sarvam_client import SarvamClient

                self._clients[name] = SarvamClient(min_interval=0)
        return self._clients[name]

    def billed(self, kind: str) -> bool:
        """Sarvam calls cost money and count against the daily AI budget."""
        return self.names[kind] == "sarvam"

    def translate(self, text: str, source: str, target: str) -> str:
        return self._client("translate").translate(text, source, target)

    def speech_to_text(self, wav: bytes, language: str | None):
        return self._client("stt").speech_to_text(wav, language)

    def text_to_speech(self, text: str, language: str, speaker: str | None = None) -> list[bytes]:
        return self._client("tts").text_to_speech(text, language, speaker)


def capabilities() -> dict:
    """What each job runs on and whether it is ready, for the apps and the admin page."""
    return {kind: {"engine": (name := engine_for(kind)), "ready": is_ready(name)} for kind in ("translate", "stt", "tts")}


def is_ready(engine: str) -> bool:
    return tinyasr.ready() if engine == "tinyasr" else bool(secrets.get("sarvam_api_key"))
