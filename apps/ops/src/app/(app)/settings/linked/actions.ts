"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// The database checks the person (head / ERP coordinator of this campus) and records every change (0563).
export async function setLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getOpsCtx();
  const on = f.get("on") === "1";
  const { data, error } = await (db as any).schema("public").rpc("link_set", { p_product: "ops", p_org: null, p_key: String(f.get("key") ?? ""), p_enabled: on });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath("/settings/linked");
  return { ok: on ? "Link switched on" : "Link switched off" };
}

export async function attachAccount(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getOpsCtx();
  const { data, error } = await (db as any).schema("public").rpc("link_attach", { p_product: "ops", p_org: null, p_account: String(f.get("account") ?? "") });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath("/settings/linked");
  return { ok: "Joined. This institution is now part of that account." };
}
