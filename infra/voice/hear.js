// TinyASR (Apache 2.0) in Node: 16 kHz sound in, words out
const fs = require('fs'), zlib = require('zlib'), D = '/app/models/listen/';
const x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(D + 'tinyasr.wasm')), { env: { now: () => performance.now() / 1000 } }).exports;
const mem = () => new Uint8Array(x.memory.buffer), put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; }, free = a => x.tinyasr_dealloc(a[0], a[1]);
const str = p => { const m = mem(); let e = p; while (m[e]) e++; return Buffer.from(m.slice(p, e)).toString('utf8'); }, cstr = s => put(Buffer.from(s + '\0'));
const vad = zlib.gunzipSync(fs.readFileSync(D + 'silero_vad.onnx.gz')), M = {};
for (const [l, f] of [['hi', 'hi-mr-ur'], ['en', 'en-ru-uk']]) { const a = put(zlib.gunzipSync(fs.readFileSync(D + f + '.tzf.gz'))), v = put(vad), e = x.tinyasr_alloc(256); mem()[e] = 0; M[l] = x.tinyasr_load(a[0], a[1], v[0], v[1], e, 256); const m = str(e); free(a); free(v); if (!M[l]) throw Error(m); }
module.exports = (pcm, lang) => {
  const l = cstr(lang), e = x.tinyasr_alloc(512); mem()[e] = 0; const f = x.tinyasr_file_new(M[lang], l[0], 4, e, 512); if (!f) throw Error(str(e)); free(l); x.tinyasr_dealloc(e, 512);
  const out = [], drain = () => { for (let r; (r = x.tinyasr_file_next(f));) out.push(...JSON.parse(str(r))); };
  for (let o = 0; o < pcm.length; o += 80000) { const c = pcm.subarray(o, o + 80000), p = x.tinyasr_alloc(c.length * 4); new Float32Array(x.memory.buffer, p, c.length).set(c); x.tinyasr_file_push(f, p, c.length); x.tinyasr_dealloc(p, c.length * 4); drain(); }
  x.tinyasr_file_finish(f); drain(); x.tinyasr_file_free(f);
  return out.map(w => typeof w === 'string' ? w : w.text ?? w.word ?? w.w ?? '').join(' ').replace(/\s+/g, ' ').trim();
};
