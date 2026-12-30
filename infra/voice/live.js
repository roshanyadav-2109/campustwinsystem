// CampusTwin's ears and voice (1175). Answers only requests signed with VOICE_SECRET over the time, the path and the body. Keeps no sound and no words.
//   /hear { lang, audio }  -> { text, filler }     /say { lang, text } -> one line { sound } for each piece     /think { code, prompt } -> { text }
// /think is the owner's own test brain (Codex, signed in by the owner on this server): it opens only with the owner's test code, never for customers.
const http = require('http'), c = require('crypto'), fs = require('fs'), os = require('os'), { spawn } = require('child_process'), hear = require('./hear.js');
const SECRET = process.env.VOICE_SECRET, CODE = process.env.TEST_CODE || ''; delete process.env.VOICE_SECRET; delete process.env.TEST_CODE;
if (!/^[0-9a-f]{64}$/.test(SECRET || '')) throw Error('VOICE_SECRET is missing');
const same = (a, b) => { const h = x => c.createHash('sha256').update(String(x)).digest(); return c.timingSafeEqual(h(a), h(b)); };
const sha = b => c.createHash('sha256').update(b).digest('hex');
function signed(q, path, body) {
  const t = Number(q.headers['x-voice-time']), s = String(q.headers['x-voice-sign'] || ''), now = Date.now() / 1000;
  if (!Number.isInteger(t) || Math.abs(now - t) > 90 || !same(s, c.createHmac('sha256', SECRET).update(`${t}\n${path}\n${sha(body)}`).digest('hex'))) return false;
  return true;
}
const say = async (text, lang) => { const r = await fetch('http://127.0.0.1:3901', { method: 'POST', body: JSON.stringify({ text, lang }) }); if (!r.ok) throw Error('voice'); return Buffer.from(await r.arrayBuffer()).toString('base64'); };
let thinking = 0;
function think(prompt, gone) {
  return new Promise((ok, no) => {
    const f = `${os.tmpdir()}/a${c.randomUUID()}.txt`, p = spawn('codex', ['exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-C', '/work', '--effort', 'low', '-o', f, '-'], { stdio: ['pipe', 'ignore', 'pipe'], env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    let e = ''; const t = setTimeout(() => p.kill('SIGKILL'), 45000); gone(() => p.kill('SIGKILL'));
    p.stderr.on('data', d => e = (e + d).slice(-600)); p.on('error', no); p.stdin.on('error', () => {}); p.stdin.end(prompt);
    p.on('close', code => { clearTimeout(t); let s = ''; try { s = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f); } catch {} if (s) return ok(s); if (!p.killed) console.log('test brain', code, /log ?in|auth|401/i.test(e) ? 'not signed in' : 'failed'); no(Error('brain')); });
  });
}
const FILL = { hi: ['हम्म एक सेकंड', 'अच्छा देखते हैं', 'हम्म अच्छा'], en: ['Hmm, one second.', 'Okay, let me see.', 'Right, okay.'] }, fill = { hi: [], en: [] };
let bad = [], open = 0;
http.createServer((q, r) => {
  const path = q.url; if (q.method === 'GET' && path === '/up') return r.writeHead(fill.en.length === 3 ? 200 : 503).end();
  if (q.method !== 'POST' || !['/hear', '/say', '/think'].includes(path)) return r.writeHead(404).end();
  const parts = []; let n = 0; q.on('error', () => {}); q.on('data', d => { n += d.length; if (n > 1.7e6) q.destroy(); else parts.push(d); });
  q.on('end', async () => {
    const raw = Buffer.concat(parts), j = (code, o) => r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (!signed(q, path, raw)) return j(401, { error: 'refused' });
    if (open >= 8) return j(503, { error: 'busy' });
    open++; let gone = false, stop = () => {}; r.on('close', () => { if (!r.writableEnded) { gone = true; stop(); } });
    try {
      const b = JSON.parse(raw), lang = b.lang === 'en' ? 'en' : 'hi';
      if (path === '/hear') {
        const a = Buffer.from(String(b.audio || ''), 'base64'), len = a.length >> 1, f = new Float32Array(len); for (let i = 0; i < len; i++) f[i] = a.readInt16LE(i * 2) / 32768;
        const text = len > 1600 ? hear(f, lang) : ''; return j(200, { text, filler: text && fill[lang].length ? fill[lang][Math.floor(Math.random() * fill[lang].length)] : undefined });
      }
      if (path === '/say') {
        r.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
        for (const p of String(b.text || '').slice(0, 900).split(/[|।\n]+/).map(x => x.trim()).filter(Boolean).slice(0, 14)) { if (gone) return; const sound = await say(p, lang); if (!gone) r.write(JSON.stringify({ sound }) + '\n'); }
        return r.end();
      }
      bad = bad.filter(t => t > Date.now() - 6e5); if (bad.length >= 10) return j(429, { error: 'wait' });
      if (!/^\d{8}$/.test(CODE) || !same(b.code, CODE)) { bad.push(Date.now()); return j(403, { error: 'code' }); }
      if (thinking >= 2) return j(503, { error: 'busy' });
      thinking++; try { return j(200, { text: await think(String(b.prompt || '').slice(0, 30000), f => { stop = f; }) }); } finally { thinking--; }
    } catch (e) { if (gone) return; console.log(path, 'failed', String(e.message).slice(0, 60)); if (r.headersSent) r.destroy(); else j(500, { error: 'failed' }); } finally { open--; }
  });
}).listen(8080, '0.0.0.0', async () => { for (let i = 0; i < 120; i++) { try { for (const l of ['hi', 'en']) while (fill[l].length < 3) fill[l].push(await say(FILL[l][fill[l].length], l)); console.log('ready'); return; } catch { await new Promise(z => setTimeout(z, 1000)); } } });
