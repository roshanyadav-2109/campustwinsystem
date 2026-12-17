// Worker entry: the edge rate limits (src/core/edge-limits.ts: sign-in pages, and public forms such as the enquiry form and the
// applicant portal's one-time code) are checked before the generated OpenNext worker runs. Everything else is the generated worker.
// Also (1049): the outbox sender's schedule (every 5 minutes on live; the demo has no schedule and never sends), and the SMTP client the
// sender uses for institutions that connect their own mail server (a raw TCP connection, which only the Worker entry can open).
import { connect } from "cloudflare:sockets";
import { limited, type LimitEnv } from "../../src/core/edge-limits.ts";
// @ts-expect-error: created by the OpenNext build
import worker from "./.open-next/worker.js";

// @ts-expect-error: created by the OpenNext build
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

type Env = LimitEnv & { SUPABASE_SERVICE_ROLE_KEY?: string; NEXT_PUBLIC_ETERNITY_SANDBOX?: string };

// ---------- SMTP (AUTH LOGIN over TLS on 465, or STARTTLS on 587 / 2525); plain text, UTF-8
type SmtpIn = { host: string; port: number; username: string; password: string; from: string; fromHeader: string; to: string; subject: string; body: string };
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const wrap76 = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");
async function smtpSend(m: SmtpIn): Promise<{ ok: boolean; ref?: string; error?: string; retry?: boolean }> {
  if (!/^[A-Za-z0-9.-]{3,200}$/.test(m.host) || ![465, 587, 2525].includes(m.port)) return { ok: false, error: "SMTP server or port not allowed." };
  if (/[\r\n<>]/.test(m.from + m.to)) return { ok: false, error: "Bad address." };
  let sock = connect({ hostname: m.host, port: m.port }, { secureTransport: m.port === 465 ? "on" : "starttls", allowHalfOpen: false });
  let reader = sock.readable.getReader(), writer = sock.writable.getWriter();
  const dec = new TextDecoder(), enc = new TextEncoder();
  let buf = "";
  const read = async (): Promise<{ code: number; text: string }> => {
    for (;;) {
      const lines = buf.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) { const text = lines.slice(0, i + 1).join("\n"); buf = lines.slice(i + 1).join("\r\n"); return { code: Number(lines[i].slice(0, 3)), text }; }
      }
      const { value, done } = await reader.read();
      if (done) throw new Error("closed");
      buf += dec.decode(value, { stream: true });
    }
  };
  const cmd = async (line: string, want: number[], what: string) => {
    await writer.write(enc.encode(line + "\r\n"));
    const r = await read();
    if (!want.includes(r.code)) throw Object.assign(new Error(`${what}: ${r.text.slice(0, 160)}`), { code: r.code });
    return r;
  };
  const run = async () => {
    const hi = await read();
    if (hi.code !== 220) throw Object.assign(new Error(`greeting: ${hi.text.slice(0, 120)}`), { code: hi.code });
    const ehlo = await cmd("EHLO eternity-admissions", [250], "EHLO");
    if (m.port !== 465) {
      if (!/STARTTLS/i.test(ehlo.text)) throw new Error("the server does not offer STARTTLS");
      await cmd("STARTTLS", [220], "STARTTLS");
      reader.releaseLock(); writer.releaseLock();
      sock = sock.startTls();
      reader = sock.readable.getReader(); writer = sock.writable.getWriter(); buf = "";
      await cmd("EHLO eternity-admissions", [250], "EHLO");
    }
    await cmd("AUTH LOGIN", [334], "AUTH");
    await cmd(b64(m.username), [334], "AUTH user");
    await cmd(b64(m.password), [235], "sign-in refused");
    await cmd(`MAIL FROM:<${m.from}>`, [250], "MAIL FROM");
    await cmd(`RCPT TO:<${m.to}>`, [250, 251], "RCPT TO");
    await cmd("DATA", [354], "DATA");
    const id = `<${crypto.randomUUID()}@eternity-admissions>`;
    const head = [`From: ${m.fromHeader}`, `To: <${m.to}>`, `Subject: =?UTF-8?B?${b64(m.subject)}?=`, `Date: ${new Date().toUTCString()}`, `Message-ID: ${id}`,
      "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64"].join("\r\n");
    const r = await cmd(`${head}\r\n\r\n${wrap76(b64(m.body))}.`, [250], "message refused");
    await writer.write(enc.encode("QUIT\r\n")).catch(() => {});
    return { ok: true, ref: (r.text.match(/queued as ([\w.-]+)/i)?.[1] ?? id).slice(0, 100) };
  };
  try {
    return await Promise.race([run(), new Promise<never>((_, no) => setTimeout(() => no(Object.assign(new Error("the mail server did not answer in 15 seconds"), { code: 0 })), 15000))]);
  } catch (e) {
    const code = (e as { code?: number }).code ?? 0;
    return { ok: false, error: `SMTP: ${(e as Error).message}`.slice(0, 280), retry: code === 0 || (code >= 400 && code < 500) };
  } finally {
    sock.close().catch(() => {});
  }
}
(globalThis as { __admSmtp?: typeof smtpSend }).__admSmtp = smtpSend;

async function drainToken(key: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("eternity-admissions:drain"));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const entry = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const stop = await limited(req, env);
    if (stop) return stop;
    return worker.fetch(req, env, ctx);
  },
  // The outbox sender (src/lib/sender-run.ts) through the app's own route, in this same Worker (no network hop).
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" || !env.SUPABASE_SERVICE_ROLE_KEY) return;
    const req = new Request("https://admissions.campustwin.org/api/connectors/drain", { method: "POST", headers: { "x-adm-drain": await drainToken(env.SUPABASE_SERVICE_ROLE_KEY) } });
    const res: Response = await worker.fetch(req, env, ctx);
    await res.body?.cancel();
  },
};
export default entry;
