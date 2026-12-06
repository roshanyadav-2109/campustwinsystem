"use client";
// The busy calls of a running test go from the browser straight to the database (the student's own sign-in; the
// database functions check everything), so hundreds of students checking in do not spend the website's request
// allowance: saving answers, checking in, leaving the page, the next question. For an exam with the room on (0845), saving
// and checking in go through the exam room first (src/lib/exam-room.ts), and directly if the room cannot settle them.
import { createClient } from "@/lib/supabase/client";
import { viaRoom } from "@/lib/exam-room";
import type { TakeQ, Where } from "@/app/dashboard/tests/actions";

let client: ReturnType<typeof createClient> | null = null;
const db = () => (client ??= createClient());
const say = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : f);
const rpc = (name: string, args: Record<string, unknown>) => db().rpc(name as never, args as never) as unknown as Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

// latest: whether this value is still the newest for its question. When the room sends a save back to the direct way, an older
// value is not re-sent behind a newer one already on its way (it could otherwise land last).
export async function liveSave(attempt: number, question: number, value: unknown, latest?: () => boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const room = await viaRoom({ op: "save", a: attempt, q: question, v: value ?? null });
  if (!room && latest && !latest()) return { ok: false, error: "A newer answer is on its way." };
  const { error } = room ?? await rpc("save_test_answer", { p_attempt: attempt, p_question: question, p_value: value ?? null });
  return error ? { ok: false, error: say(error, "The answer was not saved.") } : { ok: true };
}
export async function livePing(attempt: number, pos: number, visible: boolean, where: Where) {
  const { data } = (await viaRoom({ op: "ping", a: attempt, pos, vis: visible, lat: where?.lat ?? null, lng: where?.lng ?? null, acc: where?.acc ?? null }))
    ?? await rpc("test_ping", { p_attempt: attempt, p_pos: pos, p_visible: visible, p_lat: where?.lat ?? null, p_lng: where?.lng ?? null, p_acc: where?.acc ?? null });
  return (data ?? null) as { submitted?: boolean; inside?: boolean | null; dist?: number | null; zone?: string | null } | null;
}
export async function liveLeave(attempt: number): Promise<{ ok: true; data: { leaves: number; submitted: boolean } } | { ok: false }> {
  const { data, error } = await rpc("report_test_leave", { p_attempt: attempt });
  return error ? { ok: false } : { ok: true, data: data as { leaves: number; submitted: boolean } };
}
export async function liveNext(attempt: number): Promise<{ ok: true; pos: number; questions: TakeQ[] } | { ok: false; error: string }> {
  const { data, error } = await rpc("test_next", { p_attempt: attempt });
  if (error) return { ok: false, error: say(error, "Could not move on.") };
  const d = data as { pos: number; questions: TakeQ[] };
  return { ok: true, pos: d.pos, questions: d.questions };
}
