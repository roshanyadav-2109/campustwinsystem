"use server";
import { revalidatePath } from "next/cache";
import { gate, type Perm } from "@/lib/support";
import * as O from "@/lib/onboarding";

// Onboarding tracker (migration 1020). The page checks the permission; the database checks it again (with the person's
// institutions) and logs the change.
export type R = { ok: boolean; error?: string; message?: string; id?: number };
const no: R = { ok: false, error: "Not allowed." };
const done = (r: { error?: string; id?: number }, message?: string): R => {
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console/onboarding", "layout");
  return { ok: true, message, id: r.id };
};
const who = (perm: Perm, action: string, target: string) => gate(perm, "onboarding", action, target);

export async function startTracking(target: string): Promise<R> {
  const u = await who("onboard.manage", "start tracking", target); if (!u) return no;
  return done(await O.start(u.email, target), "Tracking started.");
}
export async function saveOnboarding(id: number, input: { owner: string; target_golive: string; status: string }): Promise<R> {
  const u = await who("onboard.manage", "change onboarding", `onboarding ${id}`); if (!u) return no;
  return done(await O.save(u.email, id, input), "Saved.");
}
export async function saveTask(id: number, task: number | null, input: Record<string, string>): Promise<R> {
  const u = await who("onboard.manage", task ? "change task" : "add task", `onboarding ${id}`); if (!u) return no;
  // a training time typed in the browser is India time
  const scheduled = input.scheduled_at ? `${input.scheduled_at}:00+05:30` : "";
  return done(await O.taskSave(u.email, id, task, { ...input, scheduled_at: scheduled }), task ? "Saved." : "Added.");
}
export async function setTaskDone(task: number, isDone: boolean): Promise<R> {
  const u = await who("onboard.manage", isDone ? "task done" : "task reopened", `task ${task}`); if (!u) return no;
  return done(await O.taskDone(u.email, task, isDone));
}
export async function removeTask(task: number): Promise<R> {
  const u = await who("onboard.manage", "remove task", `task ${task}`); if (!u) return no;
  return done(await O.taskRemove(u.email, task), "Removed.");
}
export async function addBlocker(id: number, task: number | null, body: string): Promise<R> {
  const u = await who("onboard.view", "raise blocker", `onboarding ${id}`); if (!u) return no;
  return done(await O.blockerAdd(u.email, id, task, body), "Blocker added.");
}
export async function resolveBlocker(id: number, note: string): Promise<R> {
  const u = await who("onboard.view", "resolve blocker", `blocker ${id}`); if (!u) return no;
  return done(await O.blockerResolve(u.email, id, note), "Resolved.");
}
export async function recordSignoff(id: number, name: string, on: string): Promise<R> {
  const u = await who("onboard.manage", "record sign-off", `onboarding ${id}`); if (!u) return no;
  return done(await O.signoff(u.email, id, name, on), "Sign-off recorded.");
}
