/* eslint-disable @typescript-eslint/no-explicit-any */
import { getSession } from "@/lib/session";
import { slugFromHost } from "@/lib/host-slug";
import { callOn, voice } from "@/lib/voice";
import { factsFor, rulesFor } from "@/lib/voice-facts";
import { askAi, type AiKey } from "@/core/ai/ask";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
// One turn of a voice call (1175). The sound is heard on our own server, the answer is made from the caller's own records, and it comes back line
// by line: { heard } { sound } { show, from } { sound }... { times }. Nothing of a call is kept: the page sends the last few lines again itself.
type Body = { lang?: string; child?: number; hello?: boolean; audio?: string; text?: string; code?: string; log?: { me?: boolean; text?: string }[] };
const SCHEMA = { type: "object" as const, properties: { say: { type: "string" as const }, show: { type: "string" as const }, from: { type: "string" as const } }, required: ["say", "show", "from"], additionalProperties: false as const };
const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  if (req.headers.get("x-call") !== "1") return no(403, "refused"); // another website cannot send this header
  const s = await getSession();
  if (!s) return no(401, "signed-out");
  const slug = slugFromHost(req.headers.get("host"));
  if (slug && s.school.slug && slug !== s.school.slug && !s.campuses.some((c) => c.slug === slug)) return no(403, "refused");
  const on = await callOn(s);
  if (!on || (s.school.status !== "active" && s.school.status !== "trial")) return no(404, "off");
  if (Number(req.headers.get("content-length") ?? 0) > 1_600_000) return no(413, "too-long");
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b) return no(400, "refused");
  const hindi = b.lang !== "en", lang = hindi ? "hi" : "en", stop = AbortSignal.any([req.signal, AbortSignal.timeout(75_000)]);
  if (!on.ready && !on.test) return no(503, "not-ready");

  const enc = new TextEncoder();
  const out = new ReadableStream<Uint8Array>({
    async start(c) {
      const send = (o: unknown) => { try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { /* the caller hung up */ } };
      const say = async (text: string) => {
        const r = await voice("/say", { lang, text: text.slice(0, 900) }, stop);
        if (!r.ok || !r.body) throw new Error("voice");
        const rd = r.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; c.enqueue(value); } // already one JSON line for each piece of sound
      };
      try {
        const t0 = Date.now();
        if (b.hello) {
          const parent = s.role === "guardian", first = s.role === "student";
          send({ show: hindi ? (parent ? "Namaste ji, boliye, kya jaanna hai?" : first ? "Haan bolo, kya help chahiye?" : "Namaste, boliye, kya dekhna hai?") : (parent ? "Hello! What would you like to know?" : "Hi! How can I help?") });
          await say(hindi ? (parent ? "नमस्ते जी | बोलिए क्या जानना है" : first ? "हाँ बोलो | क्या हेल्प चाहिए" : "नमस्ते | बोलिए क्या देखना है") : (parent ? "Hello! | What would you like to know?" : "Hi! | How can I help?"));
          return;
        }
        const factsP = factsFor(s, Number(b.child) || null);
        factsP.catch(() => {});
        let said = String(b.text ?? "").trim().slice(0, 400);
        if (!said) {
          const r = await voice("/hear", { lang, audio: String(b.audio ?? "") }, stop);
          if (!r.ok) throw new Error(r.status === 503 ? "busy" : "voice");
          const h = (await r.json()) as { text: string; filler?: string };
          said = h.text.slice(0, 400);
          if (!said) { send({ nothing: true }); return; }
          send({ heard: said }); if (h.filler) send({ sound: h.filler });
        } else send({ heard: said });
        const t1 = Date.now(), facts = await factsP;
        if (!facts) throw new Error("no-record");
        const log = (Array.isArray(b.log) ? b.log : []).slice(-10).map((l) => `${l?.me ? "Caller" : "You"}: ${String(l?.text ?? "").replace(/\s+/g, " ").slice(0, 300)}`);
        const system = rulesFor(facts.who, facts.name, hindi), user = `RECORD\n${facts.lines.join("\n").slice(0, 14_000)}\nEND RECORD\n\nCALL\n${[...log, `Caller: ${said}`].join("\n")}\nEND CALL\n(The caller's words come from speech recognition and may have small mistakes.)`;
        let a: Record<string, unknown>;
        if (on.ready) {
          const core = (createAdminClient() as any).schema("core"), ref = `voice:${crypto.randomUUID()}`;
          const { data: k, error } = await core.rpc("ai_begin", { p_org: on.org, p_feature: "voice_call", p_ref: ref, p_seconds: 0, p_by: s.fullName });
          if (error || !k) throw new Error(/balance|limit/i.test(error?.message ?? "") ? "balance" : "not-ready");
          const r = await askAi(k as AiKey, { system, user, schema: SCHEMA, timeout: 30_000 });
          await core.rpc("ai_end", { p_ref: ref, p_ok: r.ok, p_in: r.tokensIn, p_out: r.tokensOut, p_error: r.ok ? null : r.error });
          if (!r.ok) throw new Error("brain");
          a = r.data;
        } else {
          // our own test institutions only, until a key is chosen: the owner's test brain, opened by the owner's code
          const r = await voice("/think", { code: String(b.code ?? "").slice(0, 12), prompt: `${system}\nReply with only this JSON: {"say":"...","show":"...","from":"..."}\n\n${user}` }, stop);
          if (!r.ok) throw new Error(r.status === 403 ? "code" : r.status === 429 ? "code-wait" : r.status === 503 ? "busy" : "brain");
          const t = ((await r.json()) as { text: string }).text;
          try { a = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { throw new Error("brain"); }
        }
        const t2 = Date.now(), text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
        if (!text(a.say, 900) || !text(a.show, 900)) throw new Error("brain");
        send({ show: text(a.show, 900), from: text(a.from, 60) });
        await say(text(a.say, 900));
        send({ times: { heard: t1 - t0, thought: t2 - t1 } });
      } catch (e) {
        const m = (e as Error)?.message ?? "";
        send({ error: ["busy", "code", "code-wait", "balance", "not-ready", "no-record"].includes(m) ? m : "failed" });
        if (!req.signal.aborted && !["code", "busy"].includes(m)) console.log("voice call failed", m.slice(0, 80));
      } finally { try { c.close(); } catch { /* already closed */ } }
    },
  });
  return new Response(out, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
