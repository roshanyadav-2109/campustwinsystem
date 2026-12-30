# The two voices (Hindi, English). Listens only inside the box, on 3901.
import json, re, threading, wave, numpy as np, onnxruntime as ort, sentencepiece as spm
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
T = {"tensor(float)": np.float32, "tensor(float16)": np.float16, "tensor(int64)": np.int64, "tensor(bool)": np.bool_}
class Pocket:
    def __init__(s, d, eos, temp, tail, dot):
        s.m = json.load(open(d + "bundle.json", encoding="utf8")); s.eos, s.temp, s.tail, s.dot = eos, temp, tail, dot
        o = ort.SessionOptions(); o.intra_op_num_threads = 2; o.inter_op_num_threads = 1; o.enable_cpu_mem_arena = False
        import os
        L = lambda n: ort.InferenceSession(d + (n + "_int8.onnx" if os.path.exists(d + n + "_int8.onnx") else n + ".onnx"), sess_options=o, providers=["CPUExecutionProvider"])
        s.txt, s.main, s.flow, s.dec = L("text_conditioner"), L("flow_lm_main"), L("flow_lm_flow"), L("mimi_decoder")
        s.sp = spm.SentencePieceProcessor(); s.sp.Load(d + "tokenizer.model"); s.bos = np.load(d + "bos_before_voice.npy").astype(np.float32)
        s.ld, s.cd, s.sr = s.m["latent_dim"], s.m["conditioning_dim"], s.m["sample_rate"]
        enc = L("mimi_encoder")
        with wave.open("/app/models/voice.wav") as w: assert w.getframerate() == s.sr; a = np.frombuffer(w.readframes(-1), np.int16).astype(np.float32) / 32768
        e = enc.run(None, {enc.get_inputs()[0].name: a.reshape(1, 1, -1)})[0].reshape(1, -1, s.cd).astype(np.float32)
        s.me = s.blank(s.main, "flow_lm_state_manifest"); s.step(s.me, np.zeros((1, 0, s.ld), np.float32), np.concatenate([s.bos.reshape(1, -1, s.cd), e], 1))
    def blank(s, net, key):
        if key in s.m: return {e["input_name"]: np.full(e["shape"], {"nan": np.nan, "ones": 1}.get(e["fill"], 0), dtype=np.dtype(e["dtype"])) for e in s.m[key]}
        return {i.name: np.zeros([d if isinstance(d, int) else 0 for d in i.shape], T[i.type]) for i in net.get_inputs() if i.name.startswith("state_")}
    def step(s, st, seq, emb):
        r = s.main.run(None, {"sequence": seq, "text_embeddings": emb, **st})
        for k in st: st[k] = r[2 + int(k[6:])]
        return r[0], float(np.asarray(r[1]).reshape(-1)[0])
    def bits(s, text, seed):
        """The sound of a sentence, 80 ms at a time, while the rest of it is still being made."""
        g = np.random.default_rng(seed); st = {k: v.copy() for k, v in s.me.items()}
        if s.dot: text = text[0].upper() + text[1:] + ("" if text[-1] in ".?!" else ".")
        ids = np.array([s.sp.Encode(text)], np.int64); emb = s.txt.run(None, {"token_ids": ids})[0].reshape(1, -1, s.cd).astype(np.float32)
        none = np.zeros((1, 0, s.cd), np.float32); s.step(st, np.zeros((1, 0, s.ld), np.float32), emb)
        cur, end, ms = np.full((1, 1, s.ld), np.nan, np.float32), None, s.blank(s.dec, "mimi_state_manifest")
        for i in range(int(12.5 * (ids.shape[1] / 2.2 + 3))):
            c, e = s.step(st, cur, none)
            if e > s.eos and end is None: end = i
            if end is not None and i >= end + s.tail: break
            x = g.normal(0, s.temp ** .5, (1, s.ld)).astype(np.float32)
            x = x + s.flow.run(None, {"c": c, "s": np.zeros((1, 1), np.float32), "t": np.ones((1, 1), np.float32), "x": x})[0]
            cur = x.reshape(1, 1, s.ld)
            r = s.dec.run(None, {"latent": cur, **ms}); yield r[0].reshape(-1)
            for k in ms: ms[k] = r[1 + int(k[6:])]
    def level(s, texts):
        """How loud this voice is by itself, measured once: every sentence then gets the same gain, known before it is finished."""
        w = np.concatenate([b for t in texts for b in s.bits(t, 7)]); s.gain = .09 / max(float(np.sqrt(np.mean(w ** 2))), 1e-4); return s
    def say(s, text):
        """Pieces of sound: the first one is longer, so that the next ones are always there in time."""
        hold, n = [], 9
        for b in s.bits(text, 7):
            hold.append(b)
            if len(hold) == n: yield s.pcm(hold); hold, n = [], 5
        if hold: yield s.pcm(hold)
    def pcm(s, w): return (np.clip(np.concatenate(w) * s.gain, -.98, .98) * 32767).astype("<i2").tobytes()
V = {"hi": Pocket("/app/models/hi/", -1.0, .5, 3, False).level(["नमस्ते जी आप कैसे हैं", "आज आपकी अटेंडेंस अच्छी है"]), "en": Pocket("/app/models/en/", -4.0, .6, 4, True).level(["Hello, how are you doing today?"])}
lock = threading.Lock()
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        try:
            q = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            t = re.sub(r"\s+", " ", q["text"]).strip()
            if q["lang"] == "hi": t = re.sub(r"[।.,?!:;\"'()\-…|]", " ", t); t = re.sub(r"\s+", " ", t).strip()
        except Exception as e: print("voice", repr(e), flush=True); self.send_response(500); self.end_headers(); return
        sent = False
        try:
            with lock:
                for b in V[q["lang"]].say(t) if t else ():
                    if not sent: sent = True; self.send_response(200); self.end_headers()
                    self.wfile.write(len(b).to_bytes(4, "little") + b); self.wfile.flush()
            if not sent: self.send_response(200); self.end_headers()
            self.wfile.write(bytes(4)) # finished properly
        except (BrokenPipeError, ConnectionResetError): pass # nobody listens any more: stop making it
        except Exception as e:
            print("voice", repr(e), flush=True)
            if not sent: self.send_response(500); self.end_headers()
print("voices ready", flush=True); ThreadingHTTPServer(("127.0.0.1", 3901), H).serve_forever()
