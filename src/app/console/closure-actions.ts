"use server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { gate } from "@/lib/support";
import { refreshBrand } from "@/lib/brand-server";
import type { LinkResult } from "@/app/console/link-actions";

// Closing an institution (0930). Only console owners; the database does the work and keeps the log (core.closure_event).
async function owner(what = "closure change", target?: string | null) {
  const u = await gate("closures", "closures", what, target);
  if (!u) throw new Error("Not authorized");
  return { email: u.email, core: createAdminClient().schema("core" as never) };
}
type Res = { ok?: boolean; error?: string; id?: number } | null;
function done(paths: string[]) {
  refreshBrand();
  for (const p of paths) revalidatePath(p);
}

export async function closeInstitution(_: LinkResult, f: FormData): Promise<LinkResult> {
  const { email, core } = await owner("closed institution");
  const kind = String(f.get("kind"));
  const school = Number(f.get("school")) || null;
  const account = String(f.get("account") || "") || null;
  const name = String(f.get("name") ?? "").trim();
  const confirm = String(f.get("confirm") ?? "").trim();
  const reason = String(f.get("reason") ?? "").trim();
  if (!["campus", "account"].includes(kind)) return { ok: false, message: "Choose what to close." };
  if (!confirm || confirm.toLowerCase() !== name.toLowerCase()) return { ok: false, message: "Type the name exactly as shown to confirm." };
  const { data, error } = await core.rpc("close_institution" as never, {
    p_kind: kind, p_school: kind === "campus" ? school : null, p_account: kind === "account" ? account : null,
    p_reason: reason, p_via: "console", p_by: null, p_by_label: email,
  } as never);
  const r = data as Res;
  if (error || !r) return { ok: false, message: "Could not close it. Try again." };
  if (r.error) return { ok: false, message: r.error };
  done(["/console", "/console/closures", "/console/accounts"]);
  return { ok: true, message: `Closed. Closure ${r.id}: restore any time in the grace period from Closures.` };
}

export async function restoreClosure(_: LinkResult, f: FormData): Promise<LinkResult> {
  const { email, core } = await owner("restored closure");
  const id = Number(f.get("id"));
  const { data, error } = await core.rpc("restore_closure" as never, { p_closure: id, p_via: "console", p_by_label: email } as never);
  const r = data as Res;
  if (error || !r) return { ok: false, message: "Could not restore it. Try again." };
  if (r.error) return { ok: false, message: r.error };
  done(["/console", "/console/closures", `/console/closures/${id}`]);
  return { ok: true, message: "Restored. Everyone can sign in again." };
}

export async function setLegalHold(_: LinkResult, f: FormData): Promise<LinkResult> {
  const { email, core } = await owner("set legal hold");
  const id = Number(f.get("id"));
  const hold = f.get("hold") === "on";
  const { data, error } = await core.rpc("closure_set_hold" as never, { p_closure: id, p_hold: hold, p_note: String(f.get("note") ?? ""), p_by_label: email } as never);
  const r = data as Res;
  if (error || !r) return { ok: false, message: "Could not save. Try again." };
  if (r.error) return { ok: false, message: r.error };
  done(["/console/closures", `/console/closures/${id}`]);
  return { ok: true, message: hold ? "On legal hold: it will not be archived." : "Legal hold lifted." };
}

export async function setGraceDays(_: LinkResult, f: FormData): Promise<LinkResult> {
  const { core } = await owner("set grace days");
  const days = Number(f.get("days"));
  if (!Number.isInteger(days) || days < 1 || days > 365) return { ok: false, message: "Between 1 and 365 days." };
  const { error } = await core.from("closure_setting" as never).update({ grace_days: days } as never).eq("one" as never, true as never);
  if (error) return { ok: false, message: "Could not save. Try again." };
  revalidatePath("/console/closures");
  return { ok: true, message: `Saved: ${days} days for institutions closed from now on.` };
}
