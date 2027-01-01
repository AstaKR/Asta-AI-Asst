"""Runs TinyASR's official WebAssembly build (see tinyasr.py) inside wasmtime.

Used by the backend and by the call worker (`backend.integrations.tinyasr_wasm`), so nothing here may import Django.
Models are loaded on first use and shared by the whole process, about 100 MB of memory each.
"""

from __future__ import annotations

import gzip
import json
import threading
import time
from pathlib import Path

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


class TinyASRError(RuntimeError):
    """TinyASR could not load or stopped. After a crash the next call loads it again."""


def missing(folder: Path) -> list[str]:
    return [n for n in (ENGINE, VAD, DETECTOR, *MODELS.values()) if not (folder / n).is_file()]


def ready(folder: Path) -> bool:
    if missing(folder):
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

    def __init__(self, folder: Path):
        import wasmtime

        with _Instance._compile_lock:
            if _Instance._compiled is None:
                engine = wasmtime.Engine()
                _Instance._compiled = (engine, wasmtime.Module.from_file(engine, str(folder / ENGINE)))
        engine, module = _Instance._compiled
        self.lock = threading.Lock()
        self.broken = False
        self.store = wasmtime.Store(engine)
        clock = wasmtime.Func(self.store, wasmtime.FuncType([], [wasmtime.ValType.f64()]), time.monotonic)
        self._exports = wasmtime.Instance(self.store, module, [clock]).exports(self.store)
        self.memory = self._exports["memory"]

    def call(self, name: str, *args):
        return self._exports[name](self.store, *args)

    def put(self, data: bytes) -> tuple[int, int]:
        ptr = self.call("tinyasr_alloc", len(data)) & 0xFFFFFFFF
        if not ptr:
            raise TinyASRError("TinyASR ran out of memory.")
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


def _unpacked(folder: Path, name: str) -> bytes:
    return gzip.decompress((folder / name).read_bytes())


class Recognizer(_Instance):
    """One language. It can work on several recordings at once ("jobs"), one call at a time."""

    def __init__(self, folder: Path, language: str):
        super().__init__(folder)
        self.language = language
        model, vad, err = self.put(_unpacked(folder, MODELS[language])), self.put(_unpacked(folder, VAD)), self.put(bytes(512))
        self.models = self.call("tinyasr_load", *model, *vad, *err)
        reason = self.text(err[0])
        for block in (model, vad, err):
            self.free(block)
        if not self.models:
            raise TinyASRError(f"TinyASR could not load its {language} model: {reason}"[:200])

    def start(self) -> int:
        code, err = self.put(self.language.encode() + b"\0"), self.put(bytes(512))
        job = self.call("tinyasr_file_new", self.models, code[0], 0, *err)
        reason = self.text(err[0])
        self.free(code)
        self.free(err)
        if not job:
            raise TinyASRError(f"TinyASR: {reason}"[:200])
        return job

    def push(self, job: int, pcm: bytes) -> str:
        """pcm: float32 mono at 16 kHz. Returns the text of sentences that are complete by now, usually nothing."""
        audio = self.put(pcm)
        self.call("tinyasr_file_push", job, audio[0], len(pcm) // 4)
        self.free(audio)
        return self._written(job)

    def finish(self, job: int) -> str:
        """The rest of the text. The job is gone afterwards."""
        try:
            self.call("tinyasr_file_finish", job)
            return self._written(job)
        finally:
            self.cancel(job)

    def cancel(self, job: int) -> None:
        self.call("tinyasr_file_free", job)

    def _written(self, job: int) -> str:
        words = []
        while piece := self.call("tinyasr_file_next", job):
            words += [w["text"] for w in json.loads(self.text(piece))]
        text = " ".join(" ".join(words).split())
        # The Tamil model sometimes ends with a quote mark that was never opened.
        return text[:-1].rstrip() if text.endswith("'") and text.count("'") == 1 else text

    def transcribe(self, pcm: bytes) -> str:
        job = self.start()
        return " ".join(filter(None, (self.push(job, pcm), self.finish(job))))


class Detector(_Instance):
    """Finds speech and its language."""

    def __init__(self, folder: Path):
        super().__init__(folder)
        model, vad = self.put(_unpacked(folder, DETECTOR)), self.put(_unpacked(folder, VAD))
        self.model = self.call("tinylid_load", *model)
        if not self.model or self.call("tinylid_set_vad", self.model, *vad) != 0:
            raise TinyASRError("TinyASR could not load its language detector.")
        self.free(model)
        self.free(vad)

    def detect(self, pcm: bytes) -> str | None:
        audio, names, out = self.put(pcm), self.put(",".join(MODELS).encode() + b"\0"), self.put(bytes(32))
        found = self.call("tinylid_detect", self.model, audio[0], len(pcm) // 4, names[0], *out, 0)
        code = self.text(out[0])
        for block in (audio, names, out):
            self.free(block)
        return code if found == 1 and code in MODELS else None

    def has_speech(self, pcm: bytes) -> bool:
        """Whether a voice is heard for at least a quarter of a second; music and noise do not count."""
        audio, out = self.put(pcm), self.put(bytes(len(pcm)))
        found = self.call("tinylid_speech", self.model, audio[0], len(pcm) // 4, out[0])
        self.free(audio)
        self.free(out)
        return found > 0


_loaded: dict[str, _Instance] = {}
_load_lock = threading.Lock()


def get(folder: Path, name: str) -> _Instance:
    """name: a language in MODELS, or "detect"."""
    with _load_lock:
        if name not in _loaded or _loaded[name].broken:
            _loaded[name] = Detector(folder) if name == "detect" else Recognizer(folder, name)
        return _loaded[name]


def run(instance: _Instance, work):
    """Runs work(instance) alone on that instance. After a crash its memory is not trusted, so it is not used again."""
    import wasmtime

    with instance.lock:
        if instance.broken:
            raise TinyASRError("TinyASR stopped unexpectedly. Please try again.")
        try:
            return work(instance)
        except (wasmtime.Trap, wasmtime.WasmtimeError) as exc:
            instance.broken = True
            raise TinyASRError("TinyASR stopped unexpectedly. Please try again.") from exc
