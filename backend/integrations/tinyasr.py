"""TinyASR (Telegram, Apache-2.0): free speech-to-text that runs on this server.

It only turns speech into text; translation and voice stay with Sarvam. The official WebAssembly build runs inside
wasmtime (tinyasr_wasm.py), so there is nothing to compile and the same files work on Windows and Linux. The module
gets no files and no network: its only import is a clock.

The files (`manage.py fetch_tinyasr`) live in settings.TINYASR_DIR.
"""

from __future__ import annotations

import hashlib
import io
import wave
from pathlib import Path

from django.conf import settings

from meetings.errors import ProviderNotConfigured, ProviderUnavailable

from . import tinyasr_wasm as wasm
from .tinyasr_wasm import COMMIT, FILES, MODELS, RATE


def folder() -> Path:
    return Path(settings.TINYASR_DIR)


def missing() -> list[str]:
    return wasm.missing(folder())


def fetch():
    """Downloads the files that are not there yet, checks their SHA-256 and yields their names."""
    import httpx

    folder().mkdir(parents=True, exist_ok=True)
    for name, (path, digest) in FILES.items():
        target = folder() / name
        if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == digest:
            continue
        try:
            resp = httpx.get(f"https://raw.githubusercontent.com/dkaraush/tinyasr/{COMMIT}/{path}", timeout=300, follow_redirects=True)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise ValueError(f"Could not download {name} ({exc.__class__.__name__}).") from exc
        if hashlib.sha256(resp.content).hexdigest() != digest:
            raise ValueError(f"{name} is not the expected file. Nothing was saved.")
        part = target.with_suffix(target.suffix + ".part")
        part.write_bytes(resp.content)
        part.replace(target)
        yield name


def ready() -> bool:
    return wasm.ready(folder())


def _run(name: str, work):
    try:
        return wasm.run(wasm.get(folder(), name), work)
    except wasm.TinyASRError as exc:
        raise ProviderUnavailable(str(exc)) from exc


def _float_pcm(wav: bytes) -> bytes:
    import numpy as np

    with wave.open(io.BytesIO(wav)) as w:
        if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, RATE):
            raise ProviderUnavailable("TinyASR needs 16 kHz mono audio.")
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
    return (samples.astype("<f4") / 32768.0).tobytes()


class TinyASRClient:
    """The speech-to-text part of SarvamClient."""

    def __init__(self):
        if gone := missing():
            raise ProviderNotConfigured(f"TinyASR is not installed on this server ({len(gone)} files missing). Run: manage.py fetch_tinyasr")
        if not ready():
            raise ProviderNotConfigured("TinyASR needs the wasmtime package on this server.")

    def speech_to_text(self, wav: bytes, language: str | None) -> tuple[str, str | None]:
        """language: BCP-47 (e.g. 'ta-IN') or None to detect. Returns (transcript, language_code)."""
        pcm = _float_pcm(wav)
        code = language.split("-")[0].lower() if language else _run("detect", lambda d: d.detect(pcm))
        if code is None:
            return "", None
        if code not in MODELS:
            raise ProviderUnavailable("TinyASR here understands Tamil, Hindi and English only.")
        return _run(code, lambda r: r.transcribe(pcm)), f"{code}-IN"
