"""The first few recordings of each language from FLEURS (Google, CC BY 4.0). Reads only the start of each archive."""
import csv, io, json, tarfile, urllib.request
import numpy as np, soundfile as sf
from concurrent.futures import ThreadPoolExecutor

BASE = "https://huggingface.co/datasets/google/fleurs/resolve/main/data"
LANGS = "ta hi te kn ml mr ur bn gu pa or as".split()

def one(code):
    place = "ur_pk" if code == "ur" else f"{code}_in"
    rows = urllib.request.urlopen(f"{BASE}/{place}/dev.tsv", timeout=60).read().decode().splitlines()
    text = {p[1]: p[2] for p in (r.split("\t") for r in rows) if len(p) > 3}
    out = []
    with tarfile.open(fileobj=urllib.request.urlopen(f"{BASE}/{place}/audio/dev.tar.gz", timeout=60), mode="r|gz") as tar:
        for m in tar:
            name = m.name.split("/")[-1]
            if name in text and len(out) < 12:
                x, rate = sf.read(io.BytesIO(tar.extractfile(m).read()), dtype="float32")
                assert rate == 16000 and x.ndim == 1
                np.save(f"{code}_{len(out)}.npy", x); out.append(text[name])
            if len(out) == 12:
                break
    return code, out

with ThreadPoolExecutor(4) as pool:
    json.dump(dict(pool.map(one, LANGS)), open("text.json", "w"))
