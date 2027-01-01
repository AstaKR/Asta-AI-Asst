import json, time
import numpy as np
from engines import *

TEXT = json.load(open("text.json"))
for model, langs in (("ta-te-kn-ml.tzf", "ta te kn ml"), ("hi-mr-ur.tzf", "hi mr ur"), ("bn.tzf", "bn"), ("gu-bn-pa-si-or-as.tzf", "gu bn pa or as")):
    e = Native(model, 2); print("RES", model, e.langs())
    for lang in langs.split():
        w = n = s = 0
        for i, r in enumerate(TEXT[lang]):
            x = np.load(f"{lang}_{i}.npy"); t = time.perf_counter(); h = e.text(x, lang); s += time.perf_counter() - t
            w += errors(norm(r), norm(h)); n += len(norm(r))
        print(f"RES   {lang}: wrong words {100 * w / n:.1f}% of {n}, {s / len(TEXT[lang]):.2f} s per recording", flush=True)
