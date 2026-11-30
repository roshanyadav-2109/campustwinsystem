"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { listGoogleUsers, listMicrosoftUsers, refreshAccessToken, type FetchFn } from "@/lib/directory";
import { providerConfig, type Provider } from "@/lib/directory-config";
import type { ActionResult } from "@/components/action-form";

const FIELDS = ["name", "email", "department", "title", "manager"];
const net: FetchFn = (url, init) => fetch(url, init);

// Reads the directory (read-only) and stores a PREVIEW. Nothing in the employee list changes here.
export async function previewSync(_: ActionResult): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) return { error: "Only the owner or an HR Head can sync the directory." };
  const db = loose(ctx.db);
  const { data: conn } = await db.from("directory_conn").select("provider").eq("org_id", ctx.org.id).maybeSingle();
  const provider = conn?.provider as Provider | undefined;
  const cfg = provider ? providerConfig(provider) : null;
  if (!provider || !cfg) return { error: "The directory is not connected, or the feature is not switched on yet." };
  const { data: secret, error: se } = await db.rpc("directory_secret", { p_org: ctx.org.id });
  if (se || !secret) return { error: friendly(se?.message ?? "The saved connection could not be read. Connect again.") };
  try {
    const token = await refreshAccessToken(net, provider, secret as string, cfg);
    const listed = provider === "google" ? await listGoogleUsers(net, token) : await listMicrosoftUsers(net, token);
    const { data, error } = await db.rpc("directory_preview", { p_org: ctx.org.id, p_provider: provider, p_users: listed.users, p_complete: listed.complete });
    if (error) return { error: friendly(error.message) };
    revalidatePath("/settings/directory");
    return { ok: `Preview ready: ${data?.summary?.update ?? 0} to update, ${data?.summary?.new ?? 0} new, ${data?.summary?.check ?? 0} to check.${listed.complete ? "" : " The directory is large, so only the first people were read and nobody is marked as missing."}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The directory could not be read." };
  }
}

export async function applySync(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const run = Number(f.get("run"));
  const fields = f.getAll("field").map(String).filter((x) => FIELDS.includes(x));
  if (!Number.isInteger(run)) return { error: "Make a preview first." };
  const { data, error } = await loose(ctx.db).rpc("directory_apply", { p_run: run, p_fields: fields, p_add_new: f.get("add_new") === "on" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: `Applied: ${data?.updated ?? 0} updated, ${data?.added ?? 0} added, ${data?.marked_check ?? 0} marked to check.` };
}

export async function disconnectDirectory(): Promise<ActionResult> {
  const ctx = await getCtx();
  const { error } = await loose(ctx.db).rpc("directory_disconnect", { p_org: ctx.org.id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/directory");
  return { ok: "Directory disconnected. The saved token is deleted." };
}

export async function clearCheck(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(f.get("employee"));
  if (!Number.isInteger(id)) return { error: "Person not found." };
  const { error } = await loose(ctx.db).rpc("directory_clear_check", { p_org: ctx.org.id, p_employee: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/directory");
  return { ok: "Marked as checked." };
}
