/* eslint-disable @typescript-eslint/no-explicit-any */
import { getSession } from "@/lib/session";
import { slugFromHost } from "@/lib/host-slug";
import { callOn, voice } from "@/lib/voice";
import { factsKept, rulesFor } from "@/lib/voice-facts";
import type { AiKey } from "@/core/ai/ask";
import { streamAi } from "@/core/ai/stream";
import { sayer, soundsIn } from "@/lib/tutor";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
// One turn of a voice call (1175). The sound is heard on our own server, the answer is made from the caller's own records, and it comes back line
// by line: { heard } { sound }... { show, from, open } { times }; it starts speaking at the first finished sentence (1176). Nothing of a call is kept: the page sends the last few lines again itself.
type Body = { lang?: string; child?: number; hello?: boolean; audio?: string; text?: string; code?: string; log?: { me?: boolean; text?: string }[] };
type Found = { testing: boolean; items: { title: string; subject: string }[]; pieces: { source: number; title: string; subject: string; opens: boolean; place: string | null; body: string }[] };
const JSON_ONLY = `Reply with only one JSON object, its parts in this order: {"say":"...","show":"...","source":"...","from":"..."}`;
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
        const factsP = factsKept(s, Number(b.child) || null); // read while the greeting is spoken, ready for the first question
        factsP.catch(() => {});
        if (b.hello) {
          const parent = s.role === "guardian", first = s.role === "student";
          send({ show: hindi ? (parent ? "Namaste ji, boliye, kya jaanna hai?" : first ? "Haan bolo, kya help chahiye?" : "Namaste, boliye, kya dekhna hai?") : (parent ? "Hello! What would you like to know?" : "Hi! How can I help?") });
          await say(hindi ? (parent ? "नमस्ते जी | बोलिए क्या जानना है" : first ? "हाँ बोलो | क्या हेल्प चाहिए" : "नमस्ते | बोलिए क्या देखना है") : (parent ? "Hello! | What would you like to know?" : "Hi! | How can I help?"));
          await factsP.catch(() => null);
          return;
        }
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
        const lines = (Array.isArray(b.log) ? b.log : []).slice(-16).map((l) => ({ me: !!l?.me, text: String(l?.text ?? "").replace(/\s+/g, " ").slice(0, 500) }));
        // the class's own study material for this question; nothing to learn from while a test is running
        const { data: fd } = await (await createClient()).rpc("tutor_find" as never, { p_student: facts.student, p_said: said, p_before: lines.slice(-4).map((l) => l.text).join(" "), p_sounds: soundsIn(said, 40) } as never);
        const found = (fd ?? null) as unknown as Found | null;
        if (found?.testing) {
          send({ show: hindi ? "Abhi test chal raha hai. Test khatam hone ke baad baat karte hain. All the best!" : "A test is running now. Let us talk after it ends. All the best!" });
          await say(hindi ? "अभी टेस्ट चल रहा है | टेस्ट खत्म होने के बाद बात करते हैं | ऑल द बेस्ट" : "A test is running now. | Let us talk after it ends. | All the best!");
          return;
        }
        const pieces = found?.pieces ?? [];
        const study = pieces.length ? `\n\nSTUDY MATERIAL (from this class's teachers)\n${pieces.map((p, i) => `[${i + 1}] ${p.subject}, ${p.title}${p.place ? `, ${p.place}` : ""}\n${p.body}`).join("\n\n").slice(0, 16_000)}\nEND STUDY MATERIAL` : "";
        const have = found?.items.length ? `\nStudy material this class has: ${found.items.map((x) => `${x.subject}: ${x.title}`).join("; ").slice(0, 2500)}` : "";
        const system = `${rulesFor(facts.who, facts.name, hindi)}\n${JSON_ONLY}`, user = `RECORD\n${facts.lines.join("\n").slice(0, 14_000)}${have}\nEND RECORD${study}\n\nCALL\n${[...lines.map((l) => `${l.me ? "Caller" : "You"}: ${l.text}`), `Caller: ${said}`].join("\n")}\nEND CALL\n(The caller's words come from speech recognition and may have small mistakes.)`;
        // each finished sentence is spoken while the rest is still being written
        let first = 0, spoken = 0, talk = Promise.resolve();
        const s1 = sayer((p) => { if (spoken > 1200) return; spoken += p.length; first ||= Date.now(); talk = talk.then(() => { send({ part: p }); return say(p); }); talk.catch(() => {}); });
        if (on.ready) {
          const core = (createAdminClient() as any).schema("core"), ref = `voice:${crypto.randomUUID()}`;
          const { data: k, error } = await core.rpc("ai_begin", { p_org: on.org, p_feature: "voice_call", p_ref: ref, p_seconds: 0, p_by: s.fullName });
          if (error || !k) throw new Error(/balance|limit/i.test(error?.message ?? "") ? "balance" : "not-ready");
          const r = await streamAi(k as AiKey, { system, user, signal: AbortSignal.any([req.signal, AbortSignal.timeout(40_000)]) }, (t) => s1.add(t));
          await core.rpc("ai_end", { p_ref: ref, p_ok: r.ok || r.tokensOut > 0, p_in: r.tokensIn, p_out: r.tokensOut, p_error: r.ok ? null : r.error });
          if (!r.ok) throw new Error("brain");
        } else {
          // our own test institutions only, until a key is chosen: the owner's test brain, opened by the owner's code
          const r = await voice("/ask", { code: String(b.code ?? "").slice(0, 12), system, user }, stop);
          if (!r.ok || !r.body) { const why = ((await r.json().catch(() => null)) as { error?: string } | null)?.error; throw new Error(why === "limit" ? "limit" : r.status === 403 ? "code" : r.status === 429 ? "code-wait" : r.status === 503 ? "busy" : "brain"); }
          const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "", ended = false;
          for (;;) {
            const { done, value } = await rd.read(); if (done) break;
            buf += dec.decode(value, { stream: true });
            for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) { const m = JSON.parse(buf.slice(0, i)) as { bit?: string; end?: boolean }; buf = buf.slice(i + 1); if (m.bit) s1.add(m.bit); if (m.end) ended = true; }
          }
          if (!ended) throw new Error("brain");
        }
        const all = s1.all(); let a: Record<string, unknown> = {};
        try { a = JSON.parse(all.slice(all.indexOf("{"), all.lastIndexOf("}") + 1)); } catch { /* below */ }
        const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
        if (!spoken || !text(a.say, 2000)) throw new Error("brain");
        // the source is named by us from what was really given, never by the helper
        const src = pieces[Number(text(a.source, 6).replace(/\D/g, "")) - 1];
        send({ show: (text(a.show, 1500) || text(a.say, 1500)).replace(/\s*\|\s*/g, " "), from: src ? `${src.title}${src.place ? `, ${src.place}` : ""}` : text(a.from, 60), ...(src?.opens ? { open: src.source, at: src.place ?? "" } : {}) });
        const t2 = first || Date.now();
        await talk;
        send({ times: { heard: t1 - t0, thought: t2 - t1 } });
      } catch (e) {
        const m = (e as Error)?.message ?? "";
        send({ error: ["busy", "code", "code-wait", "balance", "not-ready", "no-record", "limit"].includes(m) ? m : "failed" });
        if (!req.signal.aborted && !["code", "busy", "limit"].includes(m)) console.log("voice call failed", m.slice(0, 80));
      } finally { try { c.close(); } catch { /* already closed */ } }
    },
  });
  return new Response(out, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
