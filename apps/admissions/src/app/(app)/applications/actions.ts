"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// The office's review of an application (adm.review_application, 1042, checks the role, the scope and the reason itself).
export async function reviewApplication(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(f.get("application"));
  const status = String(f.get("status") ?? "");
  if (!Number.isInteger(id) || id <= 0) return { error: "Application not found." };
  const { error } = await loose(ctx.db).rpc("review_application", { p_org: ctx.org.id, p_application: id, p_status: status, p_note: String(f.get("note") ?? "").trim() || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/applications/${id}`);
  revalidatePath("/applications");
  return { ok: "Saved." };
}

export async function saveForm(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes application forms." };
  let fields: unknown = [], documents: unknown = [];
  try { fields = JSON.parse(String(f.get("fields") ?? "[]")); documents = JSON.parse(String(f.get("documents") ?? "[]")); } catch { return { error: "The questions could not be read. Reload the page." }; }
  const p = {
    id: String(f.get("id") ?? "") || null, name: String(f.get("name") ?? "").trim(), programme_ids: f.getAll("programme_ids").map(String),
    instructions: String(f.get("instructions") ?? ""), fields, documents, fee: String(f.get("fee") ?? ""), opens_on: String(f.get("opens_on") ?? ""),
    closes_on: String(f.get("closes_on") ?? ""), is_open: f.get("is_open") === "on",
  };
  if (p.name.length < 2) return { error: "Name the form." };
  const { data, error } = await loose(ctx.db).rpc("save_form", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/forms");
  return p.id ? { ok: "Form saved." } : { go: `/setup/forms/${data}` };
}
