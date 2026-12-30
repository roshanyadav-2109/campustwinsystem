import "server-only";
import { createClient } from "@/lib/supabase/server";

// The caller's own call summaries (1177). The database shows each person only their own.
export type PastCall = { id: number; on: string; seconds: number; body: string };
export async function pastCalls(student: number | null): Promise<PastCall[]> {
  const { data } = await (await createClient()).rpc("call_past" as never, { p_student: student } as never);
  return Array.isArray(data) ? (data as PastCall[]) : [];
}
export async function saveCall(student: number | null, seconds: number, body: string): Promise<boolean> {
  return !(await (await createClient()).rpc("call_save" as never, { p_student: student, p_seconds: seconds, p_body: body } as never)).error;
}
export async function forgetCall(id: number): Promise<void> { await (await createClient()).rpc("call_forget" as never, { p_id: id } as never); }
