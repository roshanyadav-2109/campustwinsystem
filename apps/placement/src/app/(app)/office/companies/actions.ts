"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import { deleteObject, storageReady } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;

function companyFields(f: FormData) {
  return {
    name: str(f, "name"), sector: str(f, "sector"), website: str(f, "website"), size: str(f, "size"), hq: str(f, "hq"),
    tier: str(f, "tier") || "regular", status: str(f, "status") || "prospect", notes: str(f, "notes"),
    ...(f.has("owner_user") ? { owner_user: str(f, "owner_user") } : {}),
  };
}

export async function saveCompany(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id")) || null;
  const { data, error } = await loose(db).rpc("company_save", { p_org: org.id, p_id: id, p: companyFields(f) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/companies", "layout");
  return id ? { ok: "Company saved." } : { ok: "Company added.", go: `/office/companies/${data}` };
}

export async function blacklistCompany(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const on = f.get("on") === "1";
  const { error } = await loose(db).rpc("company_blacklist", { p_company: Number(f.get("id")), p_on: on, p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/companies", "layout");
  return { ok: on ? "Company blacklisted." : "Blacklist lifted." };
}

export async function saveContact(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("contact_save", {
    p_company: Number(f.get("company")),
    p: { id: str(f, "id") || null, name: str(f, "name"), role: str(f, "role"), email: str(f, "email"), phone: str(f, "phone"), is_primary: f.get("is_primary") === "on" },
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/office/companies/${Number(f.get("company"))}`);
  return { ok: "Contact saved." };
}

export async function deleteContact(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("contact_delete", { p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/office/companies/${Number(f.get("company"))}`);
  return { ok: "Contact removed." };
}

export async function addInteraction(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("interaction_add", {
    p_company: Number(f.get("company")), p_kind: str(f, "kind") || "note", p_note: str(f, "note"),
    p_on: str(f, "happened_on") || null, p_next: str(f, "next_follow_up") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/companies", "layout");
  return { ok: "Note added." };
}

export async function followUpDone(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("followup_done", { p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/companies", "layout");
  return { ok: "Follow-up done." };
}

export async function removeCompanyFile(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data: key, error } = await loose(db).rpc("company_file_remove", { p_id: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  const r = await deleteObject(key as string);
  if (!r.ok) await loose(db).rpc("company_file_purge_queue", { p_org: org.id, p_key: key, p_error: r.error ?? null });
  revalidatePath(`/office/companies/${Number(f.get("company"))}`);
  return { ok: "File removed." };
}

/** Retries stored-file deletes that failed earlier (at most 25 per call). Called from the companies page. */
export async function sweepCompanyFiles(): Promise<void> {
  try {
    const { db, org, isStaff } = await getCtx();
    if (!isStaff || !storageReady()) return;
    const { data } = await loose(db).rpc("company_file_purge_due", { p_org: org.id });
    const keys = (data as string[] | null) ?? [];
    if (!keys.length) return;
    const res = await Promise.all(keys.map(async (k) => ({ k, ok: (await deleteObject(k)).ok })));
    await loose(db).rpc("company_file_purge_done", { p_org: org.id, p_done: res.filter((x) => x.ok).map((x) => x.k), p_failed: res.filter((x) => !x.ok).map((x) => x.k) });
  } catch { /* never block a page */ }
}
