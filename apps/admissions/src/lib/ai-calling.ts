import "server-only";
import { askAi, type AiKey } from "@/lib/ai-ask";
import { admdb, core, noteOf, SUMMARY_SCHEMA, SUMMARY_SYSTEM, said } from "@/lib/ai-run";
import { isDemoBuild } from "@/lib/senders";

// AI calls through the calling company (Bolna): one POST starts the call; when it ends the company tells us, and we ask it ourselves, with our key, what happened.
// So a made-up message from outside can change nothing. THE DEMO NEVER CALLS: this build flag and the database (adm.ai_call_begin) both stop it.
const API = "https://api.bolna.ai", UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/* eslint-disable @typescript-eslint/no-explicit-any */
const OUTCOME: Record<string, string> = { completed: "connected", "balance-low": "connected", busy: "busy", "no-answer": "no_answer", canceled: "no_answer" };
const BROKEN = new Set(["failed", "stopped", "error"]);

export async function startAiCall(org: string, lead: number, by: string, name: string): Promise<{ error?: string }> {
  if (isDemoBuild()) return { error: "The demo never calls anyone." };
  const { data: c, error } = await admdb().rpc("ai_call_begin", { p_org: org, p_lead: lead, p_by: by, p_name: name });
  if (error || !c) return { error: said(error?.message) };
  const stop = async (why: string) => { await admdb().rpc("ai_call_finish", { p_call: c.call, p: { error: why } }); return { error: "The call could not be started. Nothing was used from your balance." }; };
  let res: Response;
  try {
    res = await fetch(`${API}/call`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${c.secret}`, "content-type": "application/json" },
      body: JSON.stringify({ agent_id: c.config?.agent_id, recipient_phone_number: c.phone, ...(c.config?.from_number ? { from_phone_number: c.config.from_number } : {}),
        user_data: { student_name: c.student, programme: c.programme ?? "", institution: c.institution ?? "", call_ref: c.call } }) });
  // no answer is not the same as no call: leave it open so it is never dialled twice; settleOld closes it
  } catch { return { error: "The calling company did not answer. Wait a few minutes before trying again." }; }
  if (res.status >= 500) return { error: "The calling company did not answer. Wait a few minutes before trying again." };
  const j = (await res.json().catch(() => null)) as any;
  if (!res.ok || !UUID.test(String(j?.execution_id ?? ""))) return stop(`Calling company answered ${res.status}`);
  await admdb().from("ai_call").update({ provider_ref: j.execution_id }).eq("id", c.call);
  return {};
}

async function callKey(): Promise<{ call?: AiKey; think?: AiKey }> {
  const { data } = await core().rpc("ai_call_keys");
  return (data ?? {}) as { call?: AiKey; think?: AiKey };
}
/** Asks the calling company about one call and, once it is over, saves it on the timeline. */
export async function settleCall(ref: string): Promise<"done" | "wait" | "unknown"> {
  if (!UUID.test(ref)) return "unknown";
  const { data: c } = await admdb().from("ai_call").select("id, state").eq("provider_ref", ref).maybeSingle();
  if (!c) return "unknown";
  if (c.state !== "calling") return "done";
  const k = await callKey();
  if (!k.call) return "wait";
  let e: any;
  try {
    const res = await fetch(`${API}/executions/${ref}`, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${k.call.secret}` } });
    if (!res.ok) return "wait";
    e = await res.json();
  } catch { return "wait"; }
  const st = String(e?.status ?? ""), seconds = Math.round(Number(e?.conversation_duration) || Number(e?.telephony_data?.duration) || 0);
  if (BROKEN.has(st) && !seconds) { await admdb().rpc("ai_call_finish", { p_call: c.id, p: { error: `Calling company: ${st}` } }); return "done"; }
  if (!OUTCOME[st] && !BROKEN.has(st)) return "wait";
  const outcome = e?.answered_by_voice_mail ? "no_answer" : seconds > 0 ? "connected" : OUTCOME[st] === "connected" ? "no_answer" : OUTCOME[st] ?? "no_answer";
  const script = String(e?.transcript ?? "").trim();
  let note: Record<string, unknown> = {};
  // the note of an AI call is part of the minutes already paid
  if (outcome === "connected" && script && k.think) {
    const a = await askAi(k.think, { system: SUMMARY_SYSTEM, user: `The call, written down:\n${script.slice(0, 40_000)}`, schema: SUMMARY_SCHEMA });
    if (a.ok && a.data.heard === "yes") note = noteOf(a.data);
  }
  await admdb().rpc("ai_call_finish", { p_call: c.id, p: { outcome, seconds, recording_url: e?.telephony_data?.recording_url ?? null, ...note } });
  return "done";
}
/** Calls whose end we were never told about. */
export async function settleOld(org: string) {
  const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const { data } = await admdb().from("ai_call").select("id, provider_ref, at").eq("org_id", org).eq("state", "calling").lt("at", ago(3)).order("at").limit(3);
  for (const c of (data ?? []) as { id: string; provider_ref: string | null; at: string }[]) {
    if (c.provider_ref && (await settleCall(c.provider_ref)) === "done") continue;
    if (c.at < ago(c.provider_ref ? 24 * 60 : 60)) await admdb().rpc("ai_call_finish", { p_call: c.id, p: { error: "No answer from the calling company" } });
  }
}
