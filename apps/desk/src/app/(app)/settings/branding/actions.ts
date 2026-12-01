"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function saveBranding(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isDeskAdmin) return { error: "Only the account owner or a desk admin can change this." };
  const name = String(f.get("brand_name") ?? "").trim();
  if (!name || name.length > 120) return { error: "Enter the name to show (up to 120 letters)." };
  const { error } = await loose(ctx.db).from("settings").update({ brand_name: name }).eq("org_id", ctx.org.id);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
