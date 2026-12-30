import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";
import { isolateCache } from "@/lib/isolate-cache";
import type { Session } from "@/lib/session";

// Voice call (1175): students, parents and teachers talk to a helper about their own records. Off everywhere until our console switches it on
// for an institution. Hearing and speaking run on our own server (infra/voice); it only answers requests signed with VOICE_SECRET.
export type VoiceState = { org: string; /** a key is chosen in Console, AI keys */ ready: boolean; /** one of our own test institutions */ test: boolean };
const WHO = new Set<string>(["student", "guardian", "subject_teacher", "class_teacher"]);
const stateOf = isolateCache<number, VoiceState | null>(30_000, async (school) => {
  const { data, error } = await (createAdminClient() as any).schema("core").rpc("voice_state", { p_school: school });
  if (error) throw new Error(error.message);
  return (data ?? null) as VoiceState | null;
});

export async function callOn(s: Session): Promise<VoiceState | null> {
  if (!process.env.VOICE_URL || !process.env.VOICE_SECRET || s.support || !WHO.has(s.navRole)) return null;
  try { return await stateOf(s.schoolId); } catch { return null; } // the switch cannot be read: closed
}

const bytes = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
/** One request to our voice server, signed over the time, the path and the body. */
export async function voice(path: "/hear" | "/say" | "/think", body: unknown, signal: AbortSignal): Promise<Response> {
  const text = JSON.stringify(body), time = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey("raw", bytes.encode(process.env.VOICE_SECRET!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = hex(await crypto.subtle.digest("SHA-256", bytes.encode(text)));
  const sign = hex(await crypto.subtle.sign("HMAC", key, bytes.encode(`${time}\n${path}\n${digest}`)));
  return fetch(process.env.VOICE_URL! + path, { method: "POST", body: text, redirect: "manual", signal, headers: { "content-type": "application/json", "x-voice-time": time, "x-voice-sign": sign } });
}
