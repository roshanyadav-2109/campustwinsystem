"use server";
import { revalidatePath } from "next/cache";
import { requireWriter } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Upload a GSTR-2B JSON downloaded from the GST portal. The database reads it, replaces any earlier upload for the same month, and matches it to the bills.
export async function importGstr2b(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await requireWriter();
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the GSTR-2B JSON file from the GST portal." };
  if (file.size > 8 * 1024 * 1024) return { error: "The file is over 8 MB." };
  let doc: unknown;
  try { doc = JSON.parse(await file.text()); } catch { return { error: "That file is not valid JSON." }; }
  const { error } = await loose(ctx.db).rpc("gstr2b_import", { p_org: ctx.org.id, p_file: file.name, p_doc: doc });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/gst/reconcile");
  return { ok: "GSTR-2B loaded and matched to your bills." };
}

export async function rematchGstr2b(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await requireWriter();
  const id = String(f.get("id") ?? "");
  if (!/^\d{1,15}$/.test(id)) return { error: "Choose a month." };
  const { error } = await loose(ctx.db).rpc("gstr2b_match", { p_import: Number(id) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/gst/reconcile");
  return { ok: "Matched again against the books." };
}
