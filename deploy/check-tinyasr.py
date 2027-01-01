"""Run inside the backend image: python - < deploy/check-tinyasr.py. Fails unless the compiled TinyASR library works."""

import math
import struct
import sys
import time
from pathlib import Path

sys.path.insert(0, "/app/backend")
from integrations import tinyasr_wasm as wasm

folder = Path("/app/tools/tinyasr")
assert (folder / wasm.NATIVE).is_file(), "libtinyasr.so is missing"
assert wasm.ready(folder)
tone = struct.pack("<32000f", *(0.2 * math.sin(i / 20) for i in range(32000)))
detector = wasm.get(folder, "detect")
assert detector._native
assert wasm.run(detector, lambda d: d.detect(bytes(128000))) is None  # silence
wasm.run(detector, lambda d: d.detect(tone))
for language in wasm.MODELS:
    began = time.monotonic()
    model = wasm.get(folder, language)
    text = wasm.run(model, lambda r: r.transcribe(tone, language))
    assert isinstance(text, str)
    print(f"{language}: ok, {time.monotonic() - began:.2f} s")
