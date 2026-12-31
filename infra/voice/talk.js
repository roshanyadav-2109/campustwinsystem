// A live call (31 Dec 2026): one brain that hears and speaks by itself, so it answers as a person does. The sound goes straight between the caller's
// browser and that brain; here a call is only opened, given notes and closed. It is the owner's own test account (Codex, signed in by the owner on
// this server): only for our own test institutions, never for customers. Everything that account can reach (apps, files, commands, web) is off.
const { spawn } = require('child_process'), c = require('crypto');
exports.OFF = [...['shell_tool', 'unified_exec', 'apps', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'browser_annotation_api', 'computer_use', 'in_app_browser', 'image_generation', 'plugins', 'remote_plugin', 'goals', 'hooks', 'skill_mcp_dependency_install', 'workspace_dependencies', 'tool_suggest', 'code_mode_host', 'external_agent_memory_import'].flatMap(f => ['--disable', f]), '-c', 'web_search="disabled"'];
const LONG = 30 * 60000, MOST = 3; // a call ends by itself after half an hour
let p = null, ready = null, n = 0, wait = new Map(); const calls = new Map(), byThread = new Map();
const send = o => p.stdin.write(JSON.stringify(o) + '\n');
const call = (method, params) => new Promise((ok, no) => { const id = ++n, t = setTimeout(() => { wait.delete(id); no(Error('brain')); }, 15000); wait.set(id, m => { clearTimeout(t); m.error ? no(why(m.error)) : ok(m.result); }); send({ id, method, params }); });
const why = e => Error(/usage.?limit|rate.?limit|quota/i.test(JSON.stringify(e ?? '')) ? 'limit' : 'brain');
function down() { const w = [...wait.values()]; p = ready = null; wait = new Map(); for (const f of w) f({ error: 'down' }); for (const k of [...calls.values()]) end(k); }
function end(k) { if (!calls.delete(k.id)) return; byThread.delete(k.thread); clearTimeout(k.late); k.no(Error('brain')); if (p) { call('thread/realtime/stop', { threadId: k.thread }).catch(() => {}).then(() => p && call('thread/unsubscribe', { threadId: k.thread })).catch(() => {}); } }
function line(s) {
  let m; try { m = JSON.parse(s); } catch { return; }
  if (m.method && m.id !== undefined) return send({ id: m.id, error: { code: -32601, message: 'not allowed' } });
  if (m.id !== undefined) { const w = wait.get(m.id); wait.delete(m.id); return w && w(m); }
  const k = byThread.get(m.params?.threadId); if (!k) return;
  if (m.method === 'thread/realtime/sdp') k.ok(m.params.sdp);
  else if (m.method === 'thread/realtime/error') { console.log('live error', String(m.params.message).replace(/\s+/g, ' ').slice(0, 120)); k.no(why(m.params.message)); }
  else if (m.method === 'thread/realtime/closed') end(k);
}
function open() {
  if (ready) return ready;
  const q = p = spawn('codex', ['app-server', ...exports.OFF], { cwd: '/work', stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  let s = ''; q.stdout.setEncoding('utf8'); q.stdout.on('data', d => { s += d; for (let i; (i = s.indexOf('\n')) >= 0;) { const l = s.slice(0, i); s = s.slice(i + 1); if (p === q) line(l); } });
  q.stdin.on('error', () => {}); q.on('error', () => p === q && down()); q.on('close', () => p === q && down());
  return ready = call('initialize', { clientInfo: { name: 'campustwin-voice', title: null, version: '1' }, capabilities: { experimentalApi: true } }).then(() => { send({ method: 'initialized' }); }).catch(e => { q.kill('SIGKILL'); if (p === q) down(); throw e; });
}
exports.open = open;
exports.start = async b => {
  if (calls.size >= MOST) throw Error('busy');
  await open();
  const prompt = String(b.prompt || '').slice(0, 45000), initialItems = (Array.isArray(b.items) ? b.items : []).slice(0, 40).map(x => ({ role: ['user', 'assistant'].includes(x.role) ? x.role : 'developer', text: String(x.text).slice(0, 13000) })), thread = (await call('thread/start', { cwd: '/work', ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', baseInstructions: String(b.base || prompt).slice(0, 45000) })).thread.id;
  const k = { id: c.randomUUID(), who: String(b.who), thread }; const got = new Promise((ok, no) => { k.ok = ok; k.no = no; });
  calls.set(k.id, k); byThread.set(thread, k); k.late = setTimeout(() => end(k), LONG); k.late.unref(); const slow = setTimeout(() => k.no(Error('brain')), 15000);
  try {
    await Promise.all([got, call('thread/realtime/start', { threadId: thread, version: 'v3', outputModality: 'audio', includeStartupContext: false, prompt, initialItems, transport: { type: 'webrtc', sdp: String(b.sdp || '').slice(0, 20000) } })]);
    return { id: k.id, sdp: await got };
  } catch (e) { end(k); throw e; } finally { clearTimeout(slow); }
};
const mine = b => { const k = calls.get(String(b.id)); return k && k.who === String(b.who) ? k : null; };
/** something to know, or that it is its turn to speak */
exports.note = async b => { const k = mine(b); if (!k) return false; await call('thread/realtime/appendText', { threadId: k.thread, role: 'developer', text: String(b.note).slice(0, 12000) }); return true; };
exports.stop = b => { const k = mine(b); if (k) end(k); return !!k; };
