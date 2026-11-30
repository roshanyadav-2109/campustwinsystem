"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fr } from "@/lib/time";
import { sendBatch, refreshRun } from "@/lib/payouts/server";

// Salary payments through the organisation's own payout account. The database decides who may (hr.payout_can repeats the role and
// different-person checks); the keys and bank details are read on the server only.
type Res = { error?: string; ok?: string; queued?: number; left_out?: { code: string; name: string; reason: string }[]; sent?: number; remaining?: number; live?: boolean };
const runId = (n: number) => (Number.isInteger(n) && n > 0 ? n : null);

export async function startPayout(run: number): Promise<Res> {
  const { db } = await getCtx();
  const id = runId(run); if (!id) return { error: "Check the run." };
  const { data, error } = await loose(db).rpc("payout_start", { p_run: id });
  if (error) return { error: fr(error.message) };
  revalidatePath("/payroll");
  const d = data as { queued: number; left_out: Res["left_out"]; mode: string };
  return { queued: d.queued, left_out: d.left_out, live: d.mode === "live" };
}

export async function sendPayoutBatch(run: number): Promise<Res> {
  const { db } = await getCtx();
  const id = runId(run); if (!id) return { error: "Check the run." };
  const { data: ok } = await loose(db).rpc("payout_can", { p_run: id });
  if (ok !== true) return { error: "You cannot send payments for this run." };
  const r = await sendBatch(id);
  return r.error ? { error: r.error } : { sent: r.sent, remaining: r.remaining };
}

export async function retryPayout(run: number): Promise<Res> {
  const { db } = await getCtx();
  const id = runId(run); if (!id) return { error: "Check the run." };
  const { data, error } = await loose(db).rpc("payout_retry", { p_run: id });
  if (error) return { error: fr(error.message) };
  revalidatePath("/payroll");
  return { queued: Number(data ?? 0) };
}

export async function refreshPayout(run: number): Promise<Res> {
  const { db } = await getCtx();
  const id = runId(run); if (!id) return { error: "Check the run." };
  const { error } = await loose(db).rpc("payout_status", { p_run: id });   // same people who may see the payments
  if (error) return { error: fr(error.message) };
  const r = await refreshRun(id);
  revalidatePath("/payroll");
  return { ok: r.checked ? `Checked ${r.checked}, ${r.changed} changed.` : "Nothing is waiting for the provider." };
}
