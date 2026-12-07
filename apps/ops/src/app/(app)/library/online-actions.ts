"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";

// E-resources and the public catalogue switch (0847). The database functions check who may change them
// (Operations access to the Library area: office, library head, librarian); these only give clearer messages.
async function call(fn: string, args: Record<string, unknown>, ok: string, fail: string): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: dbError(error, fail) };
  revalidatePath("/library", "layout");
  return { ok };
}

export async function saveEresource(_: ActionResult, f: FormData): Promise<ActionResult> {
  const url = str(f, "url"); const file = str(f, "file_url");
  if (!str(f, "title")) return { error: "Give the resource a title." };
  if (!/^https:\/\/\S+$/.test(url)) return { error: "The link must start with https://" };
  if (file && !/^https:\/\/\S+$/.test(file)) return { error: "The file link must start with https://" };
  const id = intOrNull(str(f, "id"));
  const r = await call("library_resource_save", { p: {
    id, kind: str(f, "kind"), title: str(f, "title"), url, file_url: file, provider: str(f, "provider"), subject: str(f, "subject"),
    access: str(f, "access"), audience: str(f, "audience"), programme_id: str(f, "programme_id") || null, note: str(f, "note"),
    description: str(f, "description"), active: str(f, "active") === "1",
  } }, "Saved.", "Could not save the resource.");
  return r?.ok ? { ...r, go: "/library/eresources" } : r;
}

export async function deleteEresource(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "That resource could not be found." };
  return call("library_resource_remove", { p_id: id }, "Removed.", "Could not remove it.");
}

export async function savePublicCatalogue(_: ActionResult, f: FormData): Promise<ActionResult> {
  const on = str(f, "enabled") === "1";
  return call("library_opac_settings_save", { p_enabled: on, p_intro: str(f, "intro").slice(0, 400) }, on ? "The public catalogue is on." : "The public catalogue is off.", "Could not save.");
}
