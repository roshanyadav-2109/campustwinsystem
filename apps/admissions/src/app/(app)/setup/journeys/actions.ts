"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Automatic follow-ups (1053). The database checks who may change them.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (f: FormData, k: string) => { const v = str(f, k); return /^\d{1,18}$/.test(v) ? Number(v) : null; };

export async function saveJourney(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const p = { id: idOf(f, "id"), name: str(f, "name"), trigger: str(f, "trigger"), stage: str(f, "stage"), source_id: str(f, "source_id"), utm_campaign: str(f, "utm_campaign"),
    stop_on: f.getAll("stop_on").map(String), day_cap: str(f, "day_cap"), office_hours: f.get("office_hours") === "on" };
  if (p.name.length < 2) return { error: "Name it." };
  const { data, error } = await loose(ctx.db).rpc("save_journey", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/journeys");
  return p.id ? { ok: "Saved." } : { ok: "Added. Now add its steps.", go: `/setup/journeys/${data}` };
}

export async function saveStep(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const journey = idOf(f, "journey");
  if (!journey) return { error: "Not found." };
  const unit = str(f, "wait_unit");
  const amount = Number(str(f, "wait_amount") || "0");
  const p = {
    id: idOf(f, "id"), pos: str(f, "pos"), kind: str(f, "kind"), template_id: str(f, "template_id"),
    wait_hours: amount > 0 ? String(unit === "days" ? amount * 24 : amount) : "", wait_until: str(f, "wait_until"), task_title: str(f, "task_title"), stage: str(f, "stage"),
    owner_id: str(f, "owner_id"), cond: { field: str(f, "cond_field"), value: str(f, "cond_value") }, then_pos: str(f, "then_pos"), else_pos: str(f, "else_pos"),
  };
  const { error } = await loose(ctx.db).rpc("save_journey_step", { p_org: ctx.org.id, p_journey: journey, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/setup/journeys/${journey}`);
  return { ok: p.id ? "Step saved." : "Step added." };
}

export async function stepOp(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const step = idOf(f, "step"), journey = idOf(f, "journey");
  if (!step) return { error: "Not found." };
  const op = str(f, "op");
  const { error } = op === "delete"
    ? await loose(ctx.db).rpc("delete_journey_step", { p_org: ctx.org.id, p_step: step })
    : await loose(ctx.db).rpc("move_journey_step", { p_org: ctx.org.id, p_step: step, p_up: op === "up" });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/setup/journeys/${journey}`);
  return { ok: op === "delete" ? "Step removed." : "Moved." };
}

export async function setJourneyStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const journey = idOf(f, "journey");
  if (!journey) return { error: "Not found." };
  const on = str(f, "on") === "1";
  const { error } = await loose(ctx.db).rpc("set_journey_status", { p_org: ctx.org.id, p_journey: journey, p_active: on });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/journeys"); revalidatePath(`/setup/journeys/${journey}`);
  return { ok: on ? "Switched on. New enquiries that match start it." : "Paused. Everyone in it waits where they are." };
}

export async function runJourneysNow(): Promise<ActionResult> {
  const ctx = await getCtx();
  const { data, error } = await loose(ctx.db).rpc("run_journeys", { p_org: ctx.org.id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/journeys");
  return { ok: `${Number(data ?? 0)} steps done.` };
}

export async function stopRun(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const run = idOf(f, "run"), lead = idOf(f, "lead");
  if (!run) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("stop_journey_run", { p_org: ctx.org.id, p_run: run });
  if (error) return { error: friendly(error.message) };
  if (lead) revalidatePath(`/leads/${lead}`);
  return { ok: "Stopped for this enquiry." };
}
