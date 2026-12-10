"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getConsoleUser, isAssigned, logSupport } from "@/lib/support";

// CampusTwin support officers (0265). Owner-only: add/remove officers and
// assign them to institutions. Officer: ask an institution for access, and
// record which console pages they open (the institution sees it in its log).

async function ownerOnly() {
  const u = await getConsoleUser();
  if (u?.kind !== "owner") throw new Error("Not authorized");
  return createAdminClient();
}

export type SupportResult = { ok: boolean; message: string } | null;

export async function addSupportOfficer(_prev: SupportResult, formData: FormData): Promise<SupportResult> {
  const admin = await ownerOnly();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const name = String(formData.get("name") || "").replace(/\s+/g, " ").trim();
  const phone = String(formData.get("phone") || "").trim() || null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "Type a proper email address." };
  if (!name) return { ok: false, message: "Type the officer's name." };
  const { data: owner } = await admin.from("platform_owner").select("email").eq("email", email).maybeSingle();
  if (owner) return { ok: false, message: "That email is already a console owner." };
  const { error } = await admin.from("support_officer" as never).upsert({ email, full_name: name, phone, active: true } as never, { onConflict: "email" });
  if (error) return { ok: false, message: "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/console/support-officers");
  return { ok: true, message: `${name} can now sign in to the console as a support officer.` };
}

export async function setSupportOfficerActive(formData: FormData) {
  const admin = await ownerOnly();
  const id = Number(formData.get("id"));
  const active = String(formData.get("active")) === "true";
  if (!id) return;
  await admin.from("support_officer" as never).update({ active } as never).eq("id", id);
  if (!active) await admin.from("support_grant" as never).update({ revoked_at: new Date().toISOString(), revoked_by_name: "CampusTwin (officer removed)" } as never).eq("officer_id", id).is("revoked_at", null);
  revalidatePath("/console/support-officers");
}

export async function assignSupportOfficer(formData: FormData) {
  const admin = await ownerOnly();
  const officerId = Number(formData.get("officerId"));
  const target = String(formData.get("target") || "");   // "s:<id>" school or "u:<id>" university
  const [kind, raw] = target.split(":");
  const id = Number(raw);
  if (!officerId || !id || (kind !== "s" && kind !== "u")) return;
  await admin.from("support_assignment" as never).insert({ officer_id: officerId, ...(kind === "s" ? { school_id: id } : { university_id: id }) } as never);
  revalidatePath("/console/support-officers");
}

export async function unassignSupportOfficer(formData: FormData) {
  const admin = await ownerOnly();
  const id = Number(formData.get("id"));
  if (!id) return;
  await admin.from("support_assignment" as never).delete().eq("id", id);
  revalidatePath("/console/support-officers");
}

export async function requestSupportAccess(_prev: SupportResult, formData: FormData): Promise<SupportResult> {
  const u = await getConsoleUser();
  if (u?.kind !== "support") return { ok: false, message: "Only support officers ask for access." };
  const schoolId = Number(formData.get("schoolId"));
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  if (!schoolId) return { ok: false, message: "Institution not found." };
  const { error } = await createAdminClient().rpc("support_request_access" as never, { p_email: u.email, p_school: schoolId, p_note: note || null } as never);
  if (error) return { ok: false, message: error.message.length < 160 ? error.message : "Could not send. Please try again." };
  revalidatePath("/console");
  return { ok: true, message: "Asked. The institution has been told; you'll get access once they allow it." };
}

/** A support officer opened a console page of this school (once per page per 10 minutes). */
export async function logSupportView(schoolId: number, path: string) {
  const u = await getConsoleUser();
  if (u?.kind !== "support" || !Number.isFinite(schoolId)) return;
  if (!(await isAssigned(u.email, schoolId))) return;
  await logSupport(u.email, schoolId, "view", `Opened ${path.replace(/^\/console\/school\/\d+/, "") || "/"} in the CampusTwin console`, { path });
}
