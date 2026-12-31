// CampusTwin's ears and voice (1175). Answers only requests signed with VOICE_SECRET over the time, the path and the body. Keeps no sound and no words.
//   /hear { lang, audio } -> { text, lang, filler } (lang: the one spoken so far in, the one heard out)     /say { lang, text } -> lines { sound, more }; more: goes straight on from the line before     /ask { system, user } -> lines { bit }, then { end }
//   /read?kind=pdf&size=n[&look=3], the file itself -> { pages, pieces, look }, or one page as a picture (read.py), and the file is deleted at once
//   /live { sdp, prompt, items, base, who } -> { id, sdp }, /live/note { id, who, note }, /live/stop { id, who }: a live call (talk.js)
//   /ask may carry one picture (jpg) of a page
// /ask is the owner's own test brain (Codex, signed in by the owner on this server): our website asks it only for our
// own test institutions, until a key is chosen in the console; never for customers.
const http = require('http'), c = require('crypto'), fs = require('fs'), os = require('os'), { execFile } = require('child_process'), hear = require('./hear.js'), brain = require('./brain.js'), talk = require('./talk.js');
const SECRET = process.env.VOICE_SECRET; delete process.env.VOICE_SECRET;
if (!/^[0-9a-f]{64}$/.test(SECRET || '')) throw Error('VOICE_SECRET is missing');
const same = (a, b) => { const h = x => c.createHash('sha256').update(String(x)).digest(); return c.timingSafeEqual(h(a), h(b)); };
const sha = b => c.createHash('sha256').update(b).digest('hex');
// a file is too long to add up first: its request is signed over the kind and the size instead, and the size is checked
function signed(q, path, body) {
  const t = Number(q.headers['x-voice-time']), s = String(q.headers['x-voice-sign'] || ''), now = Date.now() / 1000;
  if (!Number.isInteger(t) || Math.abs(now - t) > 90 || !same(s, c.createHmac('sha256', SECRET).update(`${t}\n${path}\n${typeof body === 'string' ? body : sha(body)}`).digest('hex'))) return false;
  return true;
}
/** the pieces of sound of one sentence, each as soon as it is made */
async function* bits(text, lang, signal) {
  const r = await fetch('http://127.0.0.1:3901', { method: 'POST', body: JSON.stringify({ text, lang }), signal }); if (!r.ok) throw Error('voice');
  let s = Buffer.alloc(0); for await (const d of r.body) { s = Buffer.concat([s, d]); while (s.length >= 4) { const n = s.readUInt32LE(0); if (!n) return; if (s.length < 4 + n) break; yield s.subarray(4, 4 + n); s = s.subarray(4 + n); } }
  throw Error('voice');
}
const say = async (text, lang) => { const all = []; for await (const b of bits(text, lang)) all.push(b); return Buffer.concat(all).toString('base64'); };
let thinking = 0, reading = 0;
const FILL = { hi: ['हम्म एक सेकंड', 'अच्छा देखते हैं', 'हम्म अच्छा'], en: ['Hmm, one second.', 'Okay, let me see.', 'Right, okay.'] }, fill = { hi: [], en: [] };
async function read(q, r) {
  const u = new URL(q.url, 'http://x'), kind = u.searchParams.get('kind'), size = Number(u.searchParams.get('size')), look = u.searchParams.get('look'), j = (code, o) => r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
  if (!signed(q, q.url, 'file')) { q.resume(); return j(401, { error: 'refused' }); }
  if (!['pdf', 'docx', 'pptx', 'jpg', 'png'].includes(kind) || (look !== null && !/^[1-9]\d{0,3}$/.test(look)) || !(size > 0 && size <= 26 * 1048576)) { q.resume(); return j(400, { error: 'broken' }); }
  if (reading >= 2) { q.resume(); return j(503, { error: 'busy' }); }
  reading++; const f = `${os.tmpdir()}/r${c.randomUUID()}`;
  try {
    let n = 0; const w = fs.createWriteStream(f, { mode: 0o600 });
    await require('stream/promises').pipeline(q, async function* (s) { for await (const d of s) { n += d.length; if (n > size) throw Error('size'); yield d; } }, w);
    if (n !== size) throw Error('size');
    const out = await new Promise((ok, no) => execFile('python3', ['-I', '/app/read.py', kind, f, ...(look ? [look] : [])], { timeout: 95000, maxBuffer: 24e6, env: { PATH: process.env.PATH } }, (e, o) => (e ? no(e) : ok(o))));
    r.writeHead(200, { 'content-type': 'application/json' }).end(out);
  } catch (e) { console.log('/read failed', String(e.message).slice(0, 40)); if (!r.headersSent && !r.destroyed) j(500, { error: 'broken' }); } finally { reading--; fs.rm(f, { force: true }, () => {}); }
}
let open = 0;
http.createServer((q, r) => {
  const path = q.url; if (q.method === 'GET' && path === '/up') return r.writeHead(fill.en.length === 3 ? 200 : 503).end();
  if (q.method === 'POST' && path.startsWith('/read?')) return void read(q, r);
  if (q.method !== 'POST' || !['/hear', '/say', '/ask', '/live', '/live/note', '/live/stop'].includes(path)) return r.writeHead(404).end();
  const parts = []; let n = 0; q.on('error', () => {}); q.on('data', d => { n += d.length; if (n > 1.7e6) q.destroy(); else parts.push(d); });
  q.on('end', async () => {
    const raw = Buffer.concat(parts), j = (code, o) => r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (!signed(q, path, raw)) return j(401, { error: 'refused' });
    if (open >= 8) return j(503, { error: 'busy' });
    if (path.startsWith('/live')) { // a live call: talk.js
      try { const b = JSON.parse(raw); return j(200, path === '/live' ? await talk.start(b) : { ok: path === '/live/note' ? await talk.note(b) : talk.stop(b) }); }
      catch (e) { console.log(path, 'failed', String(e.message).slice(0, 60)); return j(['busy', 'limit'].includes(e.message) ? 503 : 500, { error: ['busy', 'limit'].includes(e.message) ? e.message : 'failed' }); }
    }
    open++; let gone = false, stop = () => {}; r.on('close', () => { if (!r.writableEnded) { gone = true; stop(); } });
    try {
      const b = JSON.parse(raw), lang = b.lang === 'en' ? 'en' : 'hi'; if (b.test) brain.near(); // a call of our test institutions: get the next answers ready
      if (path === '/hear') {
        const a = Buffer.from(String(b.audio || ''), 'base64'), len = a.length >> 1, f = new Float32Array(len); for (let i = 0; i < len; i++) f[i] = a.readInt16LE(i * 2) / 32768;
        // the Hindi listener writes Hindi words in Hindi letters and English ones in English, so it tells the language; a word or two that both share keep the last one
        let text = len > 1600 ? hear(f, 'hi') : '', now = lang;
        if (/[\u0900-\u097f]/.test(text)) now = 'hi'; else if ((text.match(/[a-z]{2,}/gi) || []).length >= 3) now = 'en';
        if (/\b(speak|talk|explain|answer|reply|say)\b[^.?]{0,24}\bin english\b|english में\s*(बोल|बात|समझा|explain|answer|reply)/i.test(text)) now = 'en'; else if (/\b(speak|talk|explain|answer|reply|say)\b[^.?]{0,24}\bin hindi\b/i.test(text)) now = 'hi';
        if (text && !/[\u0900-\u097f]/.test(text)) text = hear(f, 'en') || text;
        return j(200, { text, lang: now, filler: text && fill[now].length ? fill[now][Math.floor(Math.random() * fill[now].length)] : undefined });
      }
      if (path === '/say') {
        const off = new AbortController(); stop = () => off.abort(); r.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
        for (const p of String(b.text || '').slice(0, 900).split(/[|।\n]+/).map(x => x.trim()).filter(Boolean).slice(0, 14)) { if (gone) return; let more = false; for await (const x of bits(p, lang, off.signal)) { if (gone) return; r.write(JSON.stringify({ sound: x.toString('base64'), ...(more ? { more } : {}) }) + '\n'); more = true; } }
        return r.end();
      }
      if (thinking >= (b.jpg ? 1 : 2)) return j(503, { error: 'busy' }); // a page to look at never takes the last place from a call
      thinking++; const pic = b.jpg ? `${os.tmpdir()}/p${c.randomUUID()}.jpg` : null;
      try {
        if (pic) fs.writeFileSync(pic, Buffer.from(String(b.jpg), 'base64'), { mode: 0o600 });
        const head = () => { if (!r.headersSent) r.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' }); };
        await brain.ask(String(b.system || '').slice(0, 12000), String(b.user || '').slice(0, 45000), d => { if (!gone) { head(); r.write(JSON.stringify({ bit: d }) + '\n'); } }, f => { stop = f; }, pic);
        head(); return r.end('{"end":true}\n');
      } catch (e) { if (e.message === 'limit' && !r.headersSent) return j(503, { error: 'limit' }); throw e; } finally { thinking--; if (pic) fs.rm(pic, { force: true }, () => {}); }
    } catch (e) { if (gone) return; console.log(path, 'failed', String(e.message).slice(0, 60)); if (r.headersSent) r.destroy(); else j(500, { error: 'failed' }); } finally { open--; }
  });
}).listen(8080, '0.0.0.0', async () => { for (let i = 0; i < 120; i++) { try { for (const l of ['hi', 'en']) while (fill[l].length < 3) fill[l].push(await say(FILL[l][fill[l].length], l)); console.log('ready'); return; } catch { await new Promise(z => setTimeout(z, 1000)); } } });
