"use client";
// The exam room (migration 0845; apps/jobs/src/exam.ts). When the running exam has the room switched on, the student's busy
// calls (saving an answer, the check-in) go to https://live.campustwin.org/exam with the student's own sign-in; the room
// sends many students' calls to the database as one, and each answer comes back exactly as the database gave it.
// The answer has the same shape as a direct database call ({ data, error }), so the callers handle it as before. null = the
// room could not settle it (switched off, not reachable, a sign-in it could not check, a timeout): the caller then makes the
// call directly, the way every exam works without the room.
import { createClient } from "@/lib/supabase/client";
import { institutionHeaders } from "@/lib/host-slug";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
let on = false;
let client: ReturnType<typeof createClient> | null = null;
const db = () => (client ??= createClient());

/** Set from the start of each exam (startTest's `room`). */
export function setExamRoom(v: boolean) { on = v; }

function endpoint(): string | null {
  if (typeof window === "undefined") return null;
  if (process.env.NEXT_PUBLIC_HOST_SUFFIX) return null;   // the demo environment has no live-signal service (eternity-jobs)
  const h = window.location.hostname;
  return h === BASE || h.endsWith("." + BASE) ? `https://live.${BASE}/exam` : null;   // other hosts: the direct way
}

export type RoomCall =
  | { op: "save"; a: number; q: number; v: unknown }
  | { op: "ping"; a: number; pos: number | null; vis: boolean; lat: number | null; lng: number | null; acc: number | null };

export async function viaRoom(call: RoomCall): Promise<{ data: unknown; error: { message: string; code?: string } | null } | null> {
  if (!on) return null;
  const url = endpoint();
  if (!url) return null;
  try {
    const { data: s } = await db().auth.getSession();
    const token = s.session?.access_token;
    if (!token) return null;
    const r = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...institutionHeaders(window.location.hostname) },
      body: JSON.stringify(call),
      // the room gives up on the database at 45 s and says so; this only covers a connection that never answers
      signal: AbortSignal.timeout(50_000),
    });
    if (r.status !== 200) return null;
    const j = (await r.json()) as { ok?: boolean; data?: unknown; code?: string; error?: string; fallback?: boolean } | null;
    if (!j || j.fallback || typeof j.ok !== "boolean") return null;
    return j.ok ? { data: j.data ?? null, error: null } : { data: null, error: { message: String(j.error ?? ""), code: j.code } };
  } catch {
    return null;
  }
}
