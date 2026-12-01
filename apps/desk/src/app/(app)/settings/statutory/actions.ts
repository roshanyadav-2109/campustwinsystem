"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => { revalidatePath("/settings", "layout"); return { ok }; };
const NO: ActionResult = { error: "Only a desk admin can change this." };

export async function installTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx(); if (!ctx.isAdmin) return NO;
  const { error } = await loose(ctx.db).rpc("install_template", { p_org: ctx.org.id, p_key: str(f, "key") });
  return error ? { error: friendly(error.message) } : done("Workflow installed. Link it to a request type under Settings, Request types.");
}

export async function saveRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx(); if (!ctx.isAdmin) return NO;
  const days = str(f, "days");
  const { error } = await loose(ctx.db).rpc("statute_rule_set", {
    p_org: ctx.org.id, p_template: str(f, "template"), p_step: str(f, "step"), p_days: /^\d+$/.test(days) ? Number(days) : null,
    p_kind: str(f, "kind") || "calendar", p_verified: f.get("verified") === "on", p_enabled: f.get("enabled") === "on", p_source: str(f, "source") || null,
  });
  return error ? { error: friendly(error.message) } : done("Timeline saved. It applies to cases that reach this step from now on.");
}

export async function saveRetention(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx(); if (!ctx.isAdmin) return NO;
  const { error } = await loose(ctx.db).rpc("case_setting_set", { p_org: ctx.org.id, p_retention: Number(str(f, "years")) });
  return error ? { error: friendly(error.message) } : done("Retention saved.");
}
