import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AiKey } from "@/core/ai/ask";
import { streamAi } from "@/core/ai/stream";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Session } from "@/lib/session";
import { voice, type VoiceState } from "@/lib/voice";

/** The voice call's thinking, given in bits as it is written: the key chosen in our console, paid from the institution's wallet; in our own test institutions the owner's test brain. */
export async function think(on: VoiceState, s: Session, o: { system: string; user: string; code?: string; /** the caller hung up */ gone?: AbortSignal; stop: AbortSignal }, bit: (t: string) => void): Promise<void> {
  if (on.ready) {
    const core = (createAdminClient() as any).schema("core"), ref = `voice:${crypto.randomUUID()}`, late = AbortSignal.timeout(40_000);
    const { data: k, error } = await core.rpc("ai_begin", { p_org: on.org, p_feature: "voice_call", p_ref: ref, p_seconds: 0, p_by: s.fullName });
    if (error || !k) throw new Error(/balance|limit/i.test(error?.message ?? "") ? "balance" : "not-ready");
    const r = await streamAi(k as AiKey, { system: o.system, user: o.user, signal: o.gone ? AbortSignal.any([o.gone, late]) : late }, bit);
    await core.rpc("ai_end", { p_ref: ref, p_ok: r.ok || r.tokensOut > 0, p_in: r.tokensIn, p_out: r.tokensOut, p_error: r.ok ? null : r.error });
    if (!r.ok) throw new Error("brain");
    return;
  }
  // our own test institutions only, until a key is chosen: opened by the owner's code
  const r = await voice("/ask", { code: String(o.code ?? "").slice(0, 12), system: o.system, user: o.user }, o.stop);
  if (!r.ok || !r.body) { const why = ((await r.json().catch(() => null)) as { error?: string } | null)?.error; throw new Error(why === "limit" ? "limit" : r.status === 403 ? "code" : r.status === 429 ? "code-wait" : r.status === 503 ? "busy" : "brain"); }
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "", ended = false;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) { const m = JSON.parse(buf.slice(0, i)) as { bit?: string; end?: boolean }; buf = buf.slice(i + 1); if (m.bit) bit(m.bit); if (m.end) ended = true; }
  }
  if (!ended) throw new Error("brain");
}
