"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveAutomation(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes automation." };
  const p = {
    id: str(f, "id") || null, name: str(f, "name"), trigger: str(f, "trigger"), stage: str(f, "stage"), after_hours: str(f, "after_hours"),
    action: str(f, "action"), template_id: str(f, "template_id"), task_title: str(f, "task_title"), is_active: f.get("is_active") === "on",
  };
  if (p.name.length < 2) return { error: "Give the rule a name." };
  if (!/^\d{1,4}$/.test(p.after_hours) || Number(p.after_hours) < 1 || Number(p.after_hours) > 2160) return { error: "Enter the hours, from 1 to 2160." };
  if (p.trigger === "stage_idle" && !p.stage) return { error: "Choose the stage." };
  if (p.action === "message" && !p.template_id) return { error: "Choose the template." };
  if (p.action === "task" && p.task_title.length < 2) return { error: "Write the task." };
  const { error } = await loose(ctx.db).rpc("save_automation", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/automation");
  return { ok: p.id ? "Rule saved." : "Rule added." };
}

export async function runNow(_: ActionResult): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head runs automation." };
  const { data, error } = await loose(ctx.db).rpc("run_automations", { p_org: ctx.org.id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: `${data ?? 0} actions taken.` };
}
