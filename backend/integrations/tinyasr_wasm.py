"""Runs TinyASR (see tinyasr.py): the native library when it is there, else its official WebAssembly build in wasmtime.

The Docker images compile the native library (NATIVE), which writes the same text 3.5 to 5 times faster. WebAssembly
needs no compiler, so it serves laptops. Used by the backend and by the call worker
(`backend.integrations.tinyasr_wasm`), so nothing here may import Django.
Models are loaded on first use and shared by the whole process, about 100 MB of memory each. Only the MAX_MODELS used
last stay loaded.
"""

from __future__ import annotations

import ctypes
import gzip
import json
import os
import struct
import threading
import time
from collections import OrderedDict
from pathlib import Path

RATE = 16000
ENGINE = "tinyasr-relaxed.wasm"
VAD = "silero_vad.onnx.gz"
NATIVE = "libtinyasr.so"
DETECTOR = "tinylid.bin.gz"
_SOUTH, _HINDI, _EAST_WEST = "ta-te-kn-ml.tzf.gz", "hi-mr-ur.tzf.gz", "gu-bn-pa-si-or-as.tzf.gz"
# The app's language code: the model that hears it.
MODELS = {
    "ta": _SOUTH, "te": _SOUTH, "kn": _SOUTH, "ml": _SOUTH,
    "hi": _HINDI, "mr": _HINDI, "ur": _HINDI,
    "bn": "bn.tzf.gz",
    "gu": _EAST_WEST, "pa": _EAST_WEST, "od": _EAST_WEST, "as": _EAST_WEST,
    "en": "en-ru-uk.tzf.gz",
}  # fmt: skip
_THEIR_CODE = {"od": "or"}  # Odia
_OUR_CODE = {v: k for k, v in _THEIR_CODE.items()}
# Spoken Hindi and Urdu are nearly the same, so a guess could write Hindi in Arabic letters. Urdu has to be chosen.
GUESSABLE = tuple(code for code in MODELS if code != "ur")
MAX_MODELS = max(1, int(os.environ.get("TINYASR_MAX_MODELS") or 3))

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
    "bn.tzf.gz": ("models/bn.tzf.gz", "acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791"),
    "gu-bn-pa-si-or-as.tzf.gz": ("models/gu-bn-pa-si-or-as.tzf.gz", "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d"),
    "en-ru-uk.tzf.gz": ("models/en-ru-uk.tzf.gz", "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53"),
}


class TinyASRError(RuntimeError):
    """TinyASR could not load or stopped. After a crash the next call loads it again."""


class TinyASRBusy(TinyASRError):
    """Others are using this model."""


def missing(folder: Path) -> list[str]:
    return [n for n in (ENGINE, VAD, DETECTOR, *dict.fromkeys(MODELS.values())) if not (folder / n).is_file()]


def ready(folder: Path) -> bool:
    if missing(folder):
        return False
    if (folder / NATIVE).is_file():
        return True
    try:
        import wasmtime  # noqa: F401
    except ImportError:
        return False
    return True


class _Native:
    """The compiled library. Same methods as _Wasm; pointers are ordinary addresses."""

    _library = None
    _P, _N, _I, _F = ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint32, ctypes.c_float
    _SIGNATURES = {
        "tinyasr_load": (_P, [_P, _N, _P, _N, _P, _N]),
        "tinyasr_free": (None, [_P]),
        "tinyasr_file_new": (_P, [_P, _P, _I, _P, _N]),
        "tinyasr_file_push": (None, [_P, _P, _N]),
        "tinyasr_file_finish": (None, [_P]),
        "tinyasr_file_next": (_P, [_P]),
        "tinyasr_file_free": (None, [_P]),
        "tinylid_load": (_P, [_P, _N]),
        "tinylid_free": (None, [_P]),
        "tinylid_set_vad": (ctypes.c_int32, [_P, _P, _N]),
        "tinylid_detect": (ctypes.c_int32, [_P, _P, _N, _P, _P, _N, _P]),
        "tinylid_speech": (ctypes.c_int64, [_P, _P, _N, _P]),
    }

    def __init__(self, folder: Path):
        if _Native._library is None:
            library = ctypes.CDLL(str(folder / NATIVE))
            for name, (result, arguments) in self._SIGNATURES.items():
                function = getattr(library, name)
                function.restype, function.argtypes = result, arguments
            _Native._library = library
        self._buffers: dict[int, ctypes.Array] = {}

    def call(self, name: str, *args):
        return getattr(_Native._library, name)(*args)

    def put(self, data: bytes) -> tuple[int, int]:
        buffer = ctypes.create_string_buffer(data, max(1, len(data)))
        self._buffers[ctypes.addressof(buffer)] = buffer
        return ctypes.addressof(buffer), len(data)

    def free(self, block: tuple[int, int]) -> None:
        del self._buffers[block[0]]

    def read(self, ptr: int, size: int) -> bytes:
        return ctypes.string_at(ptr, size)

    def text(self, ptr: int) -> str:
        return ctypes.string_at(ptr).decode("utf-8", "replace")


class _Wasm:
    """One copy of the WebAssembly module with its own memory."""

    _compiled = None
    _compile_lock = threading.Lock()

    def __init__(self, folder: Path):
        import wasmtime

        with _Wasm._compile_lock:
            if _Wasm._compiled is None:
                engine = wasmtime.Engine()
                _Wasm._compiled = (engine, wasmtime.Module.from_file(engine, str(folder / ENGINE)))
        engine, module = _Wasm._compiled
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

    def read(self, ptr: int, size: int) -> bytes:
        return bytes(self.memory.read(self.store, ptr, ptr + size))

    def text(self, ptr: int) -> str:
        ptr &= 0xFFFFFFFF
        out = bytearray()
        while True:
            part = bytes(self.memory.read(self.store, ptr + len(out), min(ptr + len(out) + 4096, self.memory.data_len(self.store))))
            end = part.find(b"\0")
            if end >= 0 or not part:
                return (out + part[: max(end, 0)]).decode("utf-8", "replace")
            out += part


class _Instance:
    """A loaded model. Not thread-safe: use it through run()."""

    _native = False

    def __init__(self, folder: Path):
        self.lock = threading.Lock()
        self.broken = False
        low = self._low = _Native(folder) if (folder / NATIVE).is_file() else _Wasm(folder)
        self._native = isinstance(low, _Native)
        self.call, self.put, self.free, self.read, self.text = low.call, low.put, low.free, low.read, low.text

    def _release(self, function: str, model) -> None:
        """WebAssembly memory goes away with the instance; the native library has to be told."""
        if model and self._native:
            self._low.call(function, model)


def _unpacked(folder: Path, name: str) -> bytes:
    return gzip.decompress((folder / name).read_bytes())


class Recognizer(_Instance):
    """One model file. It can work on several recordings at once ("jobs"), one call at a time."""

    models = None

    def __init__(self, folder: Path, name: str):
        super().__init__(folder)
        model, vad, err = self.put(_unpacked(folder, name)), self.put(_unpacked(folder, VAD)), self.put(bytes(512))
        self.models = self.call("tinyasr_load", *model, *vad, *err)
        reason = self.text(err[0])
        for block in (model, vad, err):
            self.free(block)
        if not self.models:
            raise TinyASRError(f"TinyASR could not load {name}: {reason}"[:200])

    def __del__(self):
        self._release("tinyasr_free", self.models)

    def start(self, language: str) -> int:
        code, err = self.put(_THEIR_CODE.get(language, language).encode() + b"\0"), self.put(bytes(512))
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

    def transcribe(self, pcm: bytes, language: str) -> str:
        job = self.start(language)
        return " ".join(filter(None, (self.push(job, pcm), self.finish(job))))


class Detector(_Instance):
    """Finds speech and its language."""

    model = None

    def __init__(self, folder: Path):
        super().__init__(folder)
        model, vad = self.put(_unpacked(folder, DETECTOR)), self.put(_unpacked(folder, VAD))
        self.model = self.call("tinylid_load", *model)
        if not self.model or self.call("tinylid_set_vad", self.model, *vad) != 0:
            raise TinyASRError("TinyASR could not load its language detector.")
        self.free(model)
        self.free(vad)

    def __del__(self):
        self._release("tinylid_free", self.model)

    def detect(self, pcm: bytes, among=GUESSABLE) -> tuple[str, float] | None:
        """The likeliest of these languages and how likely it is (0 to 1), or None when nobody speaks."""
        names = ",".join(_THEIR_CODE.get(code, code) for code in among)
        audio, names, out, sure = self.put(pcm), self.put(names.encode() + b"\0"), self.put(bytes(32)), self.put(bytes(4))
        found = self.call("tinylid_detect", self.model, audio[0], len(pcm) // 4, names[0], *out, sure[0])
        code, (probability,) = self.text(out[0]), struct.unpack("<f", self.read(sure[0], 4))
        for block in (audio, names, out, sure):
            self.free(block)
        code = _OUR_CODE.get(code, code)
        return (code, probability) if found == 1 and code in among else None

    def has_speech(self, pcm: bytes) -> bool:
        """Whether a voice is heard for at least a quarter of a second; music and noise do not count."""
        audio, out = self.put(pcm), self.put(bytes(len(pcm)))
        found = self.call("tinylid_speech", self.model, audio[0], len(pcm) // 4, out[0])
        self.free(audio)
        self.free(out)
        return found > 0


_loaded: OrderedDict[str, _Instance] = OrderedDict()
_load_lock = threading.Lock()


def get(folder: Path, name: str) -> _Instance:
    """name: a language in MODELS, or "detect"."""
    key = name if name == "detect" else MODELS[name]
    with _load_lock:
        if key not in _loaded or _loaded[key].broken:
            _loaded.pop(key, None)
            models = [k for k in _loaded if k != "detect"]
            if key != "detect" and len(models) >= MAX_MODELS:
                del _loaded[models[0]]  # the one unused for longest; whoever still works with it keeps it until done
            _loaded[key] = Detector(folder) if key == "detect" else Recognizer(folder, key)
        _loaded.move_to_end(key)
        return _loaded[key]


def run(instance: _Instance, work, wait: float = -1):
    """Runs work(instance) alone on that instance, after waiting at most `wait` seconds for others (-1: no limit).
    After a crash its memory is not trusted, so it is not used again."""
    if not instance.lock.acquire(timeout=wait):
        raise TinyASRBusy("TinyASR is busy.")
    try:
        if instance._native:
            return work(instance)
        import wasmtime

        if instance.broken:
            raise TinyASRError("TinyASR stopped unexpectedly. Please try again.")
        try:
            return work(instance)
        except (wasmtime.Trap, wasmtime.WasmtimeError) as exc:
            instance.broken = True
            raise TinyASRError("TinyASR stopped unexpectedly. Please try again.") from exc
    finally:
        instance.lock.release()
