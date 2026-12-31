"""TinyASR (Telegram, Apache-2.0): free speech-to-text that runs on this server.

It only turns speech into text; translation and voice stay with Sarvam. The official WebAssembly build runs inside
wasmtime, so there is nothing to compile and the same files work on Windows and Linux. The module gets no files and no
network: its only import is a clock.

The files (`manage.py fetch_tinyasr`) live in settings.TINYASR_DIR. Each language model is loaded on first use and
kept, about 100 MB of memory each per server process.
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import threading
import time
import wave
from pathlib import Path

from django.conf import settings

from meetings.errors import ProviderNotConfigured, ProviderUnavailable

RATE = 16000
ENGINE = "tinyasr-relaxed.wasm"
VAD = "silero_vad.onnx.gz"
DETECTOR = "tinylid.bin.gz"
MODELS = {"ta": "ta-te-kn-ml.tzf.gz", "hi": "hi-mr-ur.tzf.gz", "en": "en-ru-uk.tzf.gz"}

# Pinned: https://github.com/dkaraush/tinyasr (Apache-2.0). name: (path in the repository, SHA-256).
# deploy/backend.Dockerfile lists the same files; a test compares the two.
COMMIT = "388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454"
FILES = {
    "LICENSE": ("LICENSE", "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"),
    "tinyasr-relaxed.wasm": ("web/tinyasr-relaxed.wasm", "02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d"),
    "silero_vad.onnx.gz": ("models/silero_vad.onnx.gz", "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13"),
    "tinylid.bin.gz": ("models/tinylid.bin.gz", "3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79"),
    "ta-te-kn-ml.tzf.gz": ("models/ta-te-kn-ml.tzf.gz", "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853"),
    "hi-mr-ur.tzf.gz": ("models/hi-mr-ur.tzf.gz", "5f537351717b1770462a9d5b5c073e02a8f861b7610afcf517f7b7127cff3840"),
    "en-ru-uk.tzf.gz": ("models/en-ru-uk.tzf.gz", "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53"),
}


def folder() -> Path:
    return Path(settings.TINYASR_DIR)


def missing() -> list[str]:
    return [n for n in (ENGINE, VAD, DETECTOR, *MODELS.values()) if not (folder() / n).is_file()]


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
    if missing():
        return False
    try:
        import wasmtime  # noqa: F401
    except ImportError:
        return False
    return True


class _Instance:
    """One copy of the module with its own memory. Not thread-safe: use it under `lock`."""

    _compiled = None
    _compile_lock = threading.Lock()

    def __init__(self):
        import wasmtime

        with _Instance._compile_lock:
            if _Instance._compiled is None:
                engine = wasmtime.Engine()
                _Instance._compiled = (engine, wasmtime.Module.from_file(engine, str(folder() / ENGINE)))
        engine, module = _Instance._compiled
        self.lock = threading.Lock()
        self.store = wasmtime.Store(engine)
        clock = wasmtime.Func(self.store, wasmtime.FuncType([], [wasmtime.ValType.f64()]), time.monotonic)
        self._exports = wasmtime.Instance(self.store, module, [clock]).exports(self.store)
        self.memory = self._exports["memory"]

    def call(self, name: str, *args):
        return self._exports[name](self.store, *args)

    def put(self, data: bytes) -> tuple[int, int]:
        ptr = self.call("tinyasr_alloc", len(data)) & 0xFFFFFFFF
        if not ptr:
            raise ProviderUnavailable("TinyASR ran out of memory.")
        self.memory.write(self.store, data, ptr)
        return ptr, len(data)

    def free(self, block: tuple[int, int]) -> None:
        self.call("tinyasr_dealloc", *block)

    def text(self, ptr: int) -> str:
        ptr &= 0xFFFFFFFF
        out = bytearray()
        while True:
            part = bytes(self.memory.read(self.store, ptr + len(out), min(ptr + len(out) + 4096, self.memory.data_len(self.store))))
            end = part.find(b"\0")
            if end >= 0 or not part:
                return (out + part[: max(end, 0)]).decode("utf-8", "replace")
            out += part


def _unpacked(name: str) -> bytes:
    return gzip.decompress((folder() / name).read_bytes())


class _Recognizer(_Instance):
    def __init__(self, language: str):
        super().__init__()
        self.language = language
        model, vad, err = self.put(_unpacked(MODELS[language])), self.put(_unpacked(VAD)), self.put(bytes(512))
        self.models = self.call("tinyasr_load", *model, *vad, *err)
        reason = self.text(err[0])
        for block in (model, vad, err):
            self.free(block)
        if not self.models:
            raise ProviderUnavailable(f"TinyASR could not load its {language} model: {reason}"[:200])

    def transcribe(self, pcm: bytes) -> str:
        """pcm: float32 mono at 16 kHz."""
        code, err = self.put(self.language.encode() + b"\0"), self.put(bytes(512))
        job = self.call("tinyasr_file_new", self.models, code[0], 0, *err)
        reason = self.text(err[0])
        self.free(code)
        self.free(err)
        if not job:
            raise ProviderUnavailable(f"TinyASR: {reason}"[:200])
        try:
            audio = self.put(pcm)
            self.call("tinyasr_file_push", job, audio[0], len(pcm) // 4)
            self.free(audio)
            self.call("tinyasr_file_finish", job)
            words = []
            while piece := self.call("tinyasr_file_next", job):
                words += [w["text"] for w in json.loads(self.text(piece))]
            text = " ".join(" ".join(words).split())
            # The Tamil model sometimes ends with a quote mark that was never opened.
            return text[:-1].rstrip() if text.endswith("'") and text.count("'") == 1 else text
        finally:
            self.call("tinyasr_file_free", job)


class _Detector(_Instance):
    def __init__(self):
        super().__init__()
        model, vad = self.put(_unpacked(DETECTOR)), self.put(_unpacked(VAD))
        self.model = self.call("tinylid_load", *model)
        if not self.model or self.call("tinylid_set_vad", self.model, *vad) != 0:
            raise ProviderUnavailable("TinyASR could not load its language detector.")
        self.free(model)
        self.free(vad)

    def detect(self, pcm: bytes) -> str | None:
        audio, names, out = self.put(pcm), self.put(",".join(MODELS).encode() + b"\0"), self.put(bytes(32))
        found = self.call("tinylid_detect", self.model, audio[0], len(pcm) // 4, names[0], *out, 0)
        code = self.text(out[0])
        for block in (audio, names, out):
            self.free(block)
        return code if found == 1 and code in MODELS else None


_loaded: dict[str, _Instance] = {}
_load_lock = threading.Lock()


def _get(name: str) -> _Instance:
    with _load_lock:
        if name not in _loaded:
            _loaded[name] = _Detector() if name == "detect" else _Recognizer(name)
        return _loaded[name]


def _run(name: str, work):
    """Runs work(instance) alone on that instance. After a crash its memory is not trusted, so it is loaded again."""
    import wasmtime

    instance = _get(name)
    try:
        with instance.lock:
            return work(instance)
    except (wasmtime.Trap, wasmtime.WasmtimeError) as exc:
        _loaded.pop(name, None)
        raise ProviderUnavailable("TinyASR stopped unexpectedly. Please try again.") from exc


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
