import { getSession } from "@/lib/session";
import { slugFromHost } from "@/lib/host-slug";
import { callOn, voice } from "@/lib/voice";
import { think } from "@/lib/voice-brain";
import { pastCalls } from "@/lib/voice-past";
import { factsKept, rulesFor } from "@/lib/voice-facts";
import { meant, sayer, soundsIn } from "@/lib/tutor";
import { createClient, getVerifiedClaims } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
// One turn of a voice call (1175). The sound is heard on our own server, the answer is made from the caller's own records, and it comes back line
// by line: { heard } { sound }... { show, from, open }; it starts speaking at the first finished sentence (1176). The sound and the words of a call are not kept: the page sends the last few lines again itself. A short summary is (end/route.ts).
type Body = { lang?: string; child?: number; hello?: boolean; /** nobody has spoken for a while */ nudge?: boolean; audio?: string; /** what the helper was saying when this sound began */ spoke?: string; /** it was cut off in the middle */ cut?: { said?: string; left?: string }; manner?: { ms?: number; loud?: number; usualLoud?: number; usualPace?: number }; text?: string; log?: { me?: boolean; text?: string }[] };
type Found = { testing: boolean; items: { title: string; subject: string }[]; pieces: { source: number; title: string; subject: string; opens: boolean; place: string | null; body: string }[] };
const JSON_ONLY = `Reply with only one JSON object, its parts in this order: {"say":"...","show":"...","source":"...","from":"..."}`;
const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** How it was said next to how this person usually speaks: a hint about their feeling, nothing more. */
function manner(m: Body["manner"], said: string): string {
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0), loud = n(m?.loud), usual = n(m?.usualLoud), pace = said.length / Math.max(0.3, n(m?.ms) / 1000), was = n(m?.usualPace), out: string[] = [];
  if (usual) out.push(...(loud > usual * 1.8 ? ["much louder than before"] : loud < usual * 0.5 ? ["much quieter than before"] : []));
  if (was && said.length > 12) out.push(...(pace > was * 1.6 ? ["faster than before"] : pace < was * 0.55 ? ["slowly, with gaps"] : []));
  return out.length ? `\nHow they said it: ${out.join(", ")}.` : "";
}

export async function POST(req: Request) {
  if (req.headers.get("x-call") !== "1") return no(403, "refused"); // another website cannot send this header
  const began = Date.now(), claims = await getVerifiedClaims(); if (!claims) return no(401, "signed-out");
  if (Number(req.headers.get("content-length") ?? 0) > 1_600_000) return no(413, "too-long");
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b) return no(400, "refused");
  // the sound is listened to while we check who is calling; what was heard is used only after that check
  const early = b.audio ? voice("/hear", { lang: b.lang !== "en" ? "hi" : "en", audio: String(b.audio) }, AbortSignal.any([req.signal, AbortSignal.timeout(20_000)])) : null; early?.catch(() => {});
  const s = await getSession();
  if (!s) return no(401, "signed-out");
  const slug = slugFromHost(req.headers.get("host"));
  if (slug && s.school.slug && slug !== s.school.slug && !s.campuses.some((c) => c.slug === slug)) return no(403, "refused");
  const on = await callOn(s);
  if (!on || (s.school.status !== "active" && s.school.status !== "trial")) return no(404, "off");
  let hindi = b.lang !== "en", lang = hindi ? "hi" : "en"; // so far; what is heard decides
  const stop = AbortSignal.any([req.signal, AbortSignal.timeout(75_000)]);
  if (!on.ready && !on.test) return no(503, "not-ready");

  const enc = new TextEncoder();
  const out = new ReadableStream<Uint8Array>({
    async start(c) {
      const send = (o: unknown) => { try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { /* the caller hung up */ } };
      let hmm: ReturnType<typeof setTimeout> | undefined;
      const say = async (text: string) => {
        const r = await voice("/say", { lang, text: text.slice(0, 900), test: !on.ready }, stop);
        if (!r.ok || !r.body) throw new Error("voice");
        // one JSON line for each piece of sound; only whole lines go on, so nothing else can be written into the middle of one
        const rd = r.body.getReader(); let rest: Uint8Array[] = [];
        for (;;) {
          const { done, value } = await rd.read(); if (done) break;
          const end = value.lastIndexOf(10); if (end < 0) { rest.push(value); continue; }
          const all = [...rest, value.subarray(0, end + 1)], one = new Uint8Array(all.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of all) { one.set(x, at); at += x.length; }
          rest = end + 1 < value.length ? [value.subarray(end + 1)] : []; c.enqueue(one);
        }
      };
      try {
        const t0 = Date.now();
        const factsP = factsKept(s, Number(b.child) || null); // read while the greeting is spoken, ready for the first question
        factsP.catch(() => {});
        const pastP = b.hello || b.nudge ? null : factsP.then((f) => (f ? pastCalls(f.student) : [])).catch(() => []);
        if (b.hello) {
          // like a person picking up: "hello" at once, then a greeting made for this caller
          const parent = s.role === "guardian", open = hindi ? (parent ? "नमस्ते जी" : "हेलो") : "Hello";
          const first = (async () => { send({ part: open }); await say(open); })(); first.catch(() => {});
          const [facts, before] = await Promise.all([factsP, factsP.then((f) => (f ? pastCalls(f.student) : [])).catch(() => [])]); let greeted = false;
          if (facts) try {
            const at = new Date().toLocaleString("en-IN", { weekday: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
            let talk: Promise<unknown> = first; const g = sayer((p) => { greeted = true; talk = talk.then(() => { send({ part: p }); return say(p); }); talk.catch(() => {}); });
            await think(on, s, { gone: req.signal, stop: AbortSignal.any([stop, AbortSignal.timeout(12_000)]), system: `${rulesFor(facts.who, facts.name, hindi)}\n${JSON_ONLY}`,
              user: `RECORD\n${facts.lines.join("\n").slice(0, 3000)}\nEND RECORD\nIt is ${at} in India.${before[0] ? `\nYour last call with them: ${before[0].body}` : ""}\n\nThe call has just connected and you have already said hello. Greet them the way a friend does on the phone, in one or two very short sentences: ${facts.who === "student" ? "their first name, how they are, what they are up to" : facts.who === "parent" ? "ask how they are, politely; do not use the child's name as theirs" : "ask how their day is going"}. Do not offer help, do not mention marks, attendance or anything from the record. Different words each time.` }, (x) => g.add(x));
            const all = g.all(), a = JSON.parse(all.slice(all.indexOf("{"), all.lastIndexOf("}") + 1)) as { show?: string; say?: string };
            if (greeted) send({ show: String(a.show || a.say || "").replace(/\s*\|\s*/g, " ").slice(0, 300) }); await talk;
          } catch { /* the plain greeting below */ }
          if (!greeted) { await first; const [show, text] = hindi ? (parent ? ["Aap kaise hain? Boliye.", "आप कैसे हैं | बोलिए"] : ["Kya haal hai? Kya chal raha hai?", "क्या हाल है | क्या चल रहा है"]) : ["How are you doing?", "How are you doing?"]; send({ show, part: text }); await say(text); }
          return;
        }
        if (b.nudge) { const [show, text] = hindi ? ["Hello? Awaaz aa rahi hai?", "हेलो | आवाज़ आ रही है"] : ["Hello? Can you hear me?", "Hello? | Can you hear me?"]; send({ show, part: text }); await say(text); return; }
        let said = String(b.text ?? "").trim().slice(0, 400);
        if (!said) {
          if (!early) throw new Error("voice"); const r = await early;
          if (!r.ok) throw new Error(r.status === 503 ? "busy" : "voice");
          const h = (await r.json()) as { text: string; lang?: string; filler?: string };
          if (h.lang === "hi" || h.lang === "en") { lang = h.lang; hindi = lang === "hi"; }
          said = h.text.slice(0, 400);
          if (!said || (b.spoke && !meant(said, String(b.spoke).slice(0, 600), !!b.cut?.left))) { send({ nothing: true }); return; }
          send({ heard: said, lang }); if (h.filler && said.split(/\s+/).length > 4) hmm = setTimeout(() => send({ sound: h.filler }), 2200); // only when the answer is slow
        } else send({ heard: said });
        const t1 = Date.now(), facts = await factsP;
        if (!facts) throw new Error("no-record");
        const lines = (Array.isArray(b.log) ? b.log : []).slice(-16).map((l) => ({ me: !!l?.me, text: String(l?.text ?? "").replace(/\s+/g, " ").slice(0, 500) }));
        // the class's own study material for this question; nothing to learn from while a test is running
        const [{ data: fd }, before] = await Promise.all([(await createClient()).rpc("tutor_find" as never, { p_student: facts.student, p_said: said, p_before: lines.slice(-4).map((l) => l.text).join(" "), p_sounds: soundsIn(said, 40) } as never), pastP ?? []]);
        const t3 = Date.now(), found = (fd ?? null) as unknown as Found | null;
        if (found?.testing) {
          send({ show: hindi ? "Abhi test chal raha hai. Test khatam hone ke baad baat karte hain. All the best!" : "A test is running now. Let us talk after it ends. All the best!" });
          await say(hindi ? "अभी टेस्ट चल रहा है | टेस्ट खत्म होने के बाद बात करते हैं | ऑल द बेस्ट" : "A test is running now. | Let us talk after it ends. | All the best!");
          return;
        }
        const pieces = found?.pieces ?? [];
        const study = pieces.length ? `\n\nSTUDY MATERIAL (from this class's teachers)\n${pieces.map((p, i) => `[${i + 1}] ${p.subject}, ${p.title}${p.place ? `, ${p.place}` : ""}\n${p.body}`).join("\n\n").slice(0, 16_000)}\nEND STUDY MATERIAL` : "";
        const have = found?.items.length ? `\nStudy material this class has: ${found.items.map((x) => `${x.subject}: ${x.title}`).join("; ").slice(0, 2500)}` : "";
        const earlier = before.length ? `\n\nEARLIER CALLS (what you remember of them, newest first; figures may have changed since)\n${before.slice(0, 4).map((x) => `${x.on.slice(0, 10)}: ${x.body}`).join("\n")}\nEND EARLIER CALLS` : "";
        const one = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 400), cutIn = b.cut && one(b.cut.said) ? `\nThey cut in while you were speaking. They had heard: "${one(b.cut.said)}". ${one(b.cut.left) ? `Not said yet: "${one(b.cut.left)}".` : ""} Answer what they said now; go back to the rest only if it still matters.` : "";
        const system = `${rulesFor(facts.who, facts.name, hindi)}\n${JSON_ONLY}`, user = `RECORD\n${facts.lines.join("\n").slice(0, 14_000)}${have}\nEND RECORD${earlier}${study}\n\nCALL\n${[...lines.map((l) => `${l.me ? "Caller" : "You"}: ${l.text}`), `Caller: ${said}`].join("\n")}\nEND CALL${cutIn}${manner(b.manner, said)}\n(Answer the last thing the caller said, all of it and nothing else. Their words come from speech recognition and may be wrong: a sentence that already makes sense is taken exactly as it is (fraction stays fraction, never refraction or friction, even when only the other word is in their syllabus). Only a word that makes no sense there may be a wrongly heard one: take the word that sounds like it and fits this call or their studies. If it is cut short or makes no sense, never answer something they did not ask: say in a few words what you understood and ask.)`;
        // each finished sentence is spoken while the rest is still being written
        let first = 0, word = 0, spoken = 0, talk = Promise.resolve();
        const s1 = sayer((p) => { if (spoken > 1200) return; spoken += p.length; first ||= Date.now(); clearTimeout(hmm); talk = talk.then(() => { send({ part: p }); return say(p); }); talk.catch(() => {}); });
        await think(on, s, { system, user, gone: req.signal, stop }, (x) => { word ||= Date.now(); s1.add(x); });
        const all = s1.all(); let a: Record<string, unknown> = {};
        try { a = JSON.parse(all.slice(all.indexOf("{"), all.lastIndexOf("}") + 1)); } catch { /* below */ }
        const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
        if (!spoken || !text(a.say, 2000)) throw new Error("brain");
        // the source is named by us from what was really given, never by the helper
        const src = pieces[Number(text(a.source, 6).replace(/\D/g, "")) - 1];
        send({ show: (text(a.show, 1500) || text(a.say, 1500)).replace(/\s*\|\s*/g, " "), from: src ? `${src.title}${src.place ? `, ${src.place}` : ""}` : text(a.from, 60), ...(src?.opens ? { open: src.source, at: src.place ?? "" } : {}) });
        const t2 = first || Date.now();
        await talk;
        console.log("voice call times", JSON.stringify({ check: t0 - began, heard: t1 - t0, looked: t3 - t1, word: word - t3, sentence: t2 - word, all: Date.now() - began }));
      } catch (e) {
        const m = (e as Error)?.message ?? "";
        send({ error: ["busy", "balance", "not-ready", "no-record", "limit"].includes(m) ? m : "failed" });
        if (!req.signal.aborted && !["busy", "limit", "not-ready"].includes(m)) console.log("voice call failed", m.slice(0, 80));
      } finally { clearTimeout(hmm); try { c.close(); } catch { /* already closed */ } }
    },
  });
  return new Response(out, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
