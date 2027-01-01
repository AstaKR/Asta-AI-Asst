import json, time
from threading import Thread
import numpy as np
from engines import *

TEXT = json.load(open("text.json")); N = 12
MODEL = {"ta": "ta-te-kn-ml.tzf", "hi": "hi-mr-ur.tzf"}
for lang, model in MODEL.items():
    clips = [np.load(f"{lang}_{i}.npy") for i in range(N)]; five = [x[:80000] for x in clips]; same = None
    for name, make in (("wasm (now)", lambda: Wasm(model)), ("native 1 thread", lambda: Native(model, 1)), ("native 2 threads", lambda: Native(model, 2))):
        before = memory(); e = make(); e.text(clips[0], lang); ram = memory() - before
        def run(xs):
            best = []
            for x in xs:
                ts = []
                for _ in range(2): t = time.perf_counter(); out = e.text(x, lang); ts.append(time.perf_counter() - t)
                best.append((min(ts), out))
            return best
        a, b = run(clips), run(five); outs = [o for _, o in a]; same = same or outs
        wrong = sum(errors(norm(r), norm(h)) for r, h in zip(TEXT[lang], outs)); words = sum(len(norm(r)) for r in TEXT[lang])
        audio = sum(map(len, clips)) / 16000; spent = sum(t for t, _ in a)
        print(f"RES {lang} {name}: {audio / spent:.1f}x realtime, 5 s sentence {sum(t for t, _ in b) / N:.2f} s, wrong words {100 * wrong / words:.1f}%, "
              f"RAM +{ram} MB, same text as now {sum(x == y for x, y in zip(outs, same))}/{N}", flush=True)
    models = [Native(model, 1), Native(model, 1)]; took = [[], []]
    def worker(k):
        for x in five: t = time.perf_counter(); models[k].text(x, lang); took[k].append(time.perf_counter() - t)
    ts = [Thread(target=worker, args=(k,)) for k in (0, 1)]; [t.start() for t in ts]; [t.join() for t in ts]
    print(f"RES {lang} native, two people at once: 5 s sentence {sum(map(sum, took)) / (2 * N):.2f} s each", flush=True)
