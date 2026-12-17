"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { EVENTS } from "@/lib/channels";
import type { ActionResult } from "@/components/action-form";

export async function saveAutoMessages(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes these settings." };
  const p = Object.fromEntries(EVENTS.map(([k]) => [k, f.get(k) === "on"]));
  const { error } = await loose(ctx.db).rpc("set_auto_messages", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/channels");
  return { ok: "Saved." };
}

// The database checks the person and records every change (public.link_set). It returns nothing on success, or a sentence to show.
export async function setLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes product links." };
  const key = String(f.get("key") ?? "");
  const on = f.get("on") === "1";
  const { data, error } = await (ctx.db as any).schema("public").rpc("link_set", { p_product: "admissions", p_org: ctx.org.id, p_key: key, p_enabled: on, p_settings: null });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath("/settings/channels");
  return { ok: on ? "Link switched on." : "Link switched off." };
}
