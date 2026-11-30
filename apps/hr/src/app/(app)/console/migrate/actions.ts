"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { serviceClient } from "@/lib/service";
import type { ActionResult } from "@/components/action-form";

// One-off copy of a school's closed CampusTwin staff and payroll history into its HR organisation.
// Eternity's own team only; the database function behind it answers to the service key alone,
// so this server step is the only way in.
export type MoveReport = {
  school: string; applied: boolean;
  staff: { total: number; matched_by_email: number; to_add: number; added_now: number; left_out: { staff_id: number; name: string; reason: string }[] };
  salary_structures: { in_campustwin: number; archived: number; copied_now: number };
  payslips: { in_campustwin: number; net_in_campustwin: number; archived: number; net_archived: number; copied_now: number; complete: boolean };
};

export async function moveHistory(school: number, apply: boolean): Promise<{ error?: string; report?: MoveReport }> {
  const ctx = await getCtx();
  if (!ctx.billing.platformOwner) return { error: "Only the Eternity team can do this." };
  if (!Number.isInteger(school) || school <= 0) return { error: "School not found." };
  const { data, error } = await serviceClient("hr").rpc("console_migrate_campustwin", { p_school: school, p_apply: apply, p_by: ctx.email ?? "Eternity staff" });
  if (error) return { error: friendly(error.message) };
  if (apply) revalidatePath("/console/migrate");
  return { report: data as MoveReport };
}

export async function applyMove(_: ActionResult, f: FormData): Promise<ActionResult> {
  const school = Number(String(f.get("school") ?? ""));
  if (String(f.get("confirm") ?? "").trim().toLowerCase() !== "copy") return { error: "Type copy to confirm." };
  const r = await moveHistory(school, true);
  if (r.error) return { error: r.error };
  const p = r.report!.payslips;
  return { ok: `Copied. ${r.report!.staff.added_now} employees added, ${p.archived} payslips archived${p.complete ? ", totals match" : ", CHECK THE TOTALS"}.` };
}
