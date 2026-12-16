import "server-only";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAdminClient } from "@/lib/supabase/admin";
import { consoleRpc } from "@/lib/support";
import type { Person, OnbRow, OnbTask, OnbBlocker, OnbDetail } from "@/lib/onboarding-shared";

// Onboarding tracker (migration 1020). Every call names the console person; the database checks onboard.view / onboard.manage
// and the person's institutions itself, and logs each change.
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T & { error?: string }> {
  const { data, error } = await consoleRpc<T>(fn, args);
  if (error) return { error: error.message.slice(0, 240) } as T & { error?: string };
  return (data ?? { error: "Not available." }) as T & { error?: string };
}
type Ok = { ok?: boolean };
const core = () => (createAdminClient() as any).schema("core");

// reads go straight to the database (no activity line); changes carry the IP and device (consoleRpc)
async function read<T>(fn: string, args: Record<string, unknown>): Promise<T & { error?: string }> {
  const { data, error } = await core().rpc(fn, args);
  if (error) return { error: String(error.message).slice(0, 240) } as T & { error?: string };
  return (data ?? { error: "Not available." }) as T & { error?: string };
}

export const list = (email: string, status: string | null) =>
  read<Ok & { rows?: OnbRow[]; can_manage?: boolean; untracked?: { target: string; name: string }[] }>("onboard_list", { p_email: email, p_status: status });
export const get = (email: string, id: number) =>
  read<Ok & { onboarding?: OnbDetail; tasks?: OnbTask[]; blockers?: OnbBlocker[]; owners?: Person[]; people?: Person[]; can_manage?: boolean }>("onboard_get", { p_email: email, p_id: id });
export const start = (email: string, target: string) => call<Ok & { id?: number }>("onboard_start", { p_email: email, p_target: target });
export const save = (email: string, id: number, input: Record<string, unknown>) => call<Ok>("onboard_save", { p_email: email, p_id: id, p_in: input });
export const taskSave = (email: string, id: number, task: number | null, input: Record<string, unknown>) => call<Ok & { id?: number }>("onboard_task_save", { p_email: email, p_id: id, p_task: task, p_in: input });
export const taskDone = (email: string, task: number, done: boolean) => call<Ok>("onboard_task_done", { p_email: email, p_task: task, p_done: done });
export const taskRemove = (email: string, task: number) => call<Ok>("onboard_task_remove", { p_email: email, p_task: task });
export const blockerAdd = (email: string, id: number, task: number | null, body: string) => call<Ok>("onboard_blocker_add", { p_email: email, p_id: id, p_task: task, p_body: body });
export const blockerResolve = (email: string, id: number, note: string) => call<Ok>("onboard_blocker_resolve", { p_email: email, p_blocker: id, p_note: note });
export const signoff = (email: string, id: number, name: string, on: string) => call<Ok>("onboard_signoff", { p_email: email, p_id: id, p_name: name, p_on: on || null });

export * from "@/lib/onboarding-shared";
