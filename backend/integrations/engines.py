"""Routes each AI job (translate / speech-to-text / text-to-speech) to its engine.

Translation and voice: Sarvam (cloud, paid). Speech-to-text: TinyASR (free, on this server) or Sarvam, the
administrator's choice, else STT_ENGINE. Calls have their own choice ("call_stt", else CALL_STT_ENGINE), which the call
worker asks for when a call starts. With TinyASR, Sarvam steps in when TinyASR does not know the language, is busy, is
not installed or fails. With Sarvam, TinyASR never steps in.
"""

from __future__ import annotations

import logging

from django.conf import settings

from meetings.errors import ProviderError, ProviderNotConfigured

from . import secrets, tinyasr

log = logging.getLogger(__name__)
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
        self.heard_by: str | None = None  # the engine that did the last speech_to_text

    def _client(self, kind: str):
        return self._engine(self.names[kind])

    def _engine(self, name: str):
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

    def speech_to_text(self, wav: bytes, language: str | None, *, among: list[str] | None = None, before_paid=None):
        """among: the languages it can be when `language` is None. before_paid() runs before Sarvam is asked and may
        refuse by raising (the daily budget)."""
        self.heard_by = None
        if self.names["stt"] == "tinyasr":
            try:
                result = self._engine("tinyasr").speech_to_text(wav, language, among)
            except ProviderError as exc:
                if not is_ready("sarvam"):
                    raise
                log.info("Sarvam steps in for TinyASR: %s", exc)
            else:
                self.heard_by = "tinyasr"
                return result
        if before_paid:
            before_paid()
        result = self._engine("sarvam").speech_to_text(wav, language)
        self.heard_by = "sarvam"
        return result

    def text_to_speech(self, text: str, language: str, speaker: str | None = None) -> list[bytes]:
        return self._client("tts").text_to_speech(text, language, speaker)


def capabilities() -> dict:
    """What each job runs on and whether it is ready, for the apps and the admin page."""
    return {kind: {"engine": (name := engine_for(kind)), "ready": is_ready(name) or is_ready("sarvam")} for kind in ("translate", "stt", "tts")}


def is_ready(engine: str) -> bool:
    return tinyasr.ready() if engine == "tinyasr" else bool(secrets.get("sarvam_api_key"))
