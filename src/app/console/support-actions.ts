"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { can, getConsoleUser, isAssigned, logActivity, logSupport } from "@/lib/support";

// Customer success at an assigned institution (0265): ask it for "can make changes", and record which console pages they
// open (the institution sees it in its access log). People and assignments are managed on the Team page (1001).

export type SupportResult = { ok: boolean; message: string } | null;

export async function requestSupportAccess(_prev: SupportResult, formData: FormData): Promise<SupportResult> {
  const u = await getConsoleUser();
  if (!u || !can(u, "inst.assigned") || !u.officerId) return { ok: false, message: "Only Customer success and Onboarding ask for access." };
  const schoolId = Number(formData.get("schoolId"));
  const note = String(formData.get("note") || "").trim().slice(0, 500);
  if (!schoolId) return { ok: false, message: "Institution not found." };
  await logActivity(u, "institutions", "asked for change access", `school ${schoolId}`);
  const { error } = await createAdminClient().rpc("support_request_access" as never, { p_email: u.email, p_school: schoolId, p_note: note || null } as never);
  if (error) return { ok: false, message: error.message.length < 160 ? error.message : "Could not send. Please try again." };
  revalidatePath("/console");
  return { ok: true, message: "Asked. The institution has been told; you'll get access once they allow it." };
}

/** A scoped member (Customer success, Onboarding) opened a console page of this school (once per page per 10 minutes). */
export async function logSupportView(schoolId: number, path: string) {
  const u = await getConsoleUser();
  if (!u?.scoped || !Number.isFinite(schoolId)) return;
  if (!(await isAssigned(u.email, schoolId))) return;
  await logSupport(u.email, schoolId, "view", `Opened ${path.replace(/^\/console\/school\/\d+/, "") || "/"} in the CampusTwin console`, { path });
}
