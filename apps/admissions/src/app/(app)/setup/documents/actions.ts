"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The head's document checklist rules (1044). The database checks the role again.
export async function saveRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes the document checklist." };
  const label = String(f.get("label") ?? "").trim();
  if (label.length < 2) return { error: "Name the document." };
  const category = String(f.get("category") ?? "");
  if (!["", "general", "obc", "sc", "st", "ews", "pwd"].includes(category)) return { error: "Choose who it is for." };
  const id = String(f.get("id") ?? "");
  const p = {
    id: id || null, programme_id: String(f.get("programme_id") ?? "") || null, category, label: label.slice(0, 120),
    required: f.get("required") === "on", needs_original: f.get("needs_original") === "on",
  };
  const { error } = await loose(ctx.db).rpc("save_doc_rule", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/documents");
  return { ok: id ? "Saved." : "Added." };
}

export async function deleteRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes the document checklist." };
  const id = Number(f.get("id"));
  if (!Number.isInteger(id) || id <= 0) return { error: "Rule not found." };
  const { error } = await loose(ctx.db).rpc("delete_doc_rule", { p_org: ctx.org.id, p_id: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/documents");
  return { ok: "Removed." };
}
