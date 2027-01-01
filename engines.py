import ctypes as c, glob, json, time, unicodedata
import numpy as np

read = lambda n: open(f"src/models/{n}", "rb").read()

class Native:
    def __init__(self, model, threads=1):
        L = self.L = c.CDLL(glob.glob("src/target/release/libtinyasr.so")[0])
        V, S = c.c_void_p, c.c_size_t
        for name, res, args in (("load", V, [c.c_char_p, S, c.c_char_p, S, c.c_char_p, S]), ("set_threads", None, [V, c.c_uint32]),
            ("lang_count", c.c_uint32, [V]), ("lang", c.c_char_p, [V, c.c_uint32]),
            ("file_new", V, [V, c.c_char_p, c.c_uint32, c.c_char_p, S]), ("file_push", None, [V, V, S]), ("file_finish", None, [V]),
            ("file_next", c.c_char_p, [V]), ("file_free", None, [V])):
            f = getattr(L, "tinyasr_" + name); f.restype, f.argtypes = res, args
        err = c.create_string_buffer(512); a, v = read(model), read("silero_vad.onnx")
        self.m = L.tinyasr_load(a, len(a), v, len(v), err, 512); assert self.m, err.value
        L.tinyasr_set_threads(self.m, threads)
    def langs(self): return [self.L.tinyasr_lang(self.m, i).decode() for i in range(self.L.tinyasr_lang_count(self.m))]
    def text(self, x, lang):
        L, err = self.L, c.create_string_buffer(512)
        f = L.tinyasr_file_new(self.m, lang.encode(), 0, err, 512); assert f, err.value
        L.tinyasr_file_push(f, x.ctypes.data, len(x)); L.tinyasr_file_finish(f); out = []
        while (p := L.tinyasr_file_next(f)): out += [w["text"] for w in json.loads(p)]
        L.tinyasr_file_free(f); return " ".join(out)

class Wasm:
    code = None
    def __init__(self, model):
        import wasmtime as w
        if Wasm.code is None:
            e = w.Engine(); Wasm.code = (e, w.Module.from_file(e, "src/web/tinyasr-relaxed.wasm"))
        e, mod = Wasm.code; self.s = w.Store(e)
        self.x = w.Instance(self.s, mod, [w.Func(self.s, w.FuncType([], [w.ValType.f64()]), time.monotonic)]).exports(self.s)
        a, v, err = self.put(read(model)), self.put(read("silero_vad.onnx")), self.put(bytes(512))
        self.m = self.call("load", *a, *v, *err); assert self.m, self.str(err[0])
        for b in (a, v, err): self.call("dealloc", *b)
    def call(self, n, *a): return self.x["tinyasr_" + n](self.s, *a)
    def put(self, b):
        p = self.call("alloc", len(b)) & 0xFFFFFFFF; self.x["memory"].write(self.s, b, p); return p, len(b)
    def str(self, p):
        p &= 0xFFFFFFFF; b = bytes(self.x["memory"].read(self.s, p, min(p + 200000, self.x["memory"].data_len(self.s)))); return b[:b.index(0)].decode()
    def text(self, x, lang):
        l, err = self.put(lang.encode() + b"\0"), self.put(bytes(512)); f = self.call("file_new", self.m, l[0], 0, *err); assert f, self.str(err[0])
        a = self.put(x.tobytes()); self.call("file_push", f, a[0], len(x)); self.call("file_finish", f); out = []
        while (p := self.call("file_next", f)): out += [w["text"] for w in json.loads(self.str(p))]
        self.call("file_free", f)
        for b in (l, err, a): self.call("dealloc", *b)
        return " ".join(out)

def norm(s): return "".join(ch if unicodedata.category(ch)[0] in "LMN" else " " for ch in unicodedata.normalize("NFC", s).lower()).split()
def errors(a, b):
    p = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        q = [i]
        for j, y in enumerate(b, 1): q.append(min(p[j] + 1, q[-1] + 1, p[j - 1] + (x != y)))
        p = q
    return p[-1]
def memory(): return next(int(l.split()[1]) // 1024 for l in open("/proc/self/status") if l.startswith("VmRSS"))
