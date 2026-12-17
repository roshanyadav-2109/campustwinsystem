"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function saveFeeSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes fee settings." };
  const fin = String(f.get("fin_org") ?? "");
  if (fin && !/^[0-9a-f-]{36}$/i.test(fin)) return { error: "Choose a Finance organisation from the list." };
  const note = String(f.get("note") ?? "").trim().slice(0, 500);
  const { error } = await loose(ctx.db).rpc("set_fee_settings", { p_org: ctx.org.id, p_fin_org: fin || null, p_note: note });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/fees");
  return { ok: "Saved." };
}
