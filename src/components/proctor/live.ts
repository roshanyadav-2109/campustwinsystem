"use client";
// The busy calls of a proctored exam go from the browser straight to the database (like src/lib/test-live.ts): what the
// page saw (full screen, focus, copy/paste) and the check-in. The database decides weights and only ever adds. The check-in of
// an exam with the room on (0845) goes through the exam room first (src/lib/exam-room.ts), and directly if it cannot.
import { createClient } from "@/lib/supabase/client";
import { viaRoom } from "@/lib/exam-room";
import type { Where } from "@/app/dashboard/tests/actions";

let client: ReturnType<typeof createClient> | null = null;
const db = () => (client ??= createClient());
const rpc = (name: string, args: Record<string, unknown>) => db().rpc(name as never, args as never) as unknown as Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

export type ProctorInfo = { proctor?: boolean; fullscreen_required?: boolean; ip_rules?: boolean; warn_text?: string | null; warn_at?: string | null; warn_seen?: boolean;
  ended?: boolean; end_reason?: string | null; flags_end?: boolean; deadline?: string; extra_minutes?: number; held?: boolean; submitted?: boolean; inside?: boolean | null; dist?: number | null; zone?: string | null };
export type Live = { ok: true; info: ProctorInfo } | { ok: false; error: string };
const fail = (e: { message: string; code?: string }) => ({ ok: false as const, error: e.code === "P0001" || e.message.length < 200 ? e.message : "No connection." });

export type ProctorKind = "fullscreen_exit" | "fullscreen_enter" | "blur" | "focus" | "copy" | "paste" | "contextmenu" | "warn_seen";
export async function proctorEvent(attempt: number, kind: ProctorKind, q?: number): Promise<Live> {
  const { data, error } = await rpc("proctor_event", { p_attempt: attempt, p_kind: kind, p_q: q ?? null });
  return error ? fail(error) : { ok: true, info: (data ?? {}) as ProctorInfo };
}
export async function proctorPing(attempt: number, pos: number, visible: boolean, where: Where): Promise<Live> {
  const { data, error } = (await viaRoom({ op: "ping", a: attempt, pos, vis: visible, lat: where?.lat ?? null, lng: where?.lng ?? null, acc: where?.acc ?? null }))
    ?? await rpc("test_ping", { p_attempt: attempt, p_pos: pos, p_visible: visible, p_lat: where?.lat ?? null, p_lng: where?.lng ?? null, p_acc: where?.acc ?? null });
  return error ? fail(error) : { ok: true, info: (data ?? {}) as ProctorInfo };
}
/** The message the database gives when the attempt moved to another device. */
export const isTakenOver = (msg: string | null | undefined) => !!msg && /open on another device/i.test(msg);
