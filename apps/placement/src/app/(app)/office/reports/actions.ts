"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import { money } from "@/lib/offer";
import { LABELS } from "@/lib/reports";
import type { ActionResult } from "@/components/action-form";

// Package D: outcomes (higher studies, entrepreneurs, placed outside the cell), exam qualifications and report settings.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const done = (ok: string): ActionResult => { revalidatePath("/office/reports"); return { ok }; };

async function studentByRoll(roll: string): Promise<{ id: number } | { error: string }> {
  const { db, org } = await getCtx();
  if (!roll) return { error: "Enter the roll number." };
  const { data } = await loose(db).from("student").select("id").eq("org_id", org.id).ilike("roll_number", roll.replace(/[%_\\]/g, "\\$&")).limit(2);
  const rows = (data ?? []) as { id: number }[];
  return rows.length === 1 ? rows[0] : { error: "No student with that roll number in your scope." };
}

export async function saveOutcome(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const st = await studentByRoll(str(f, "roll"));
  if ("error" in st) return { error: st.error };
  const kind = str(f, "kind");
  const pkg = money(str(f, "package"));
  if (Number.isNaN(pkg)) return { error: "Package: enter an amount." };
  const { error } = await loose(db).rpc("save_outcome", { p_org: org.id, p_student: st.id, p_kind: kind === "clear" ? null : kind, p_employer: str(f, "employer") || null,
    p_package: pkg, p_institution: str(f, "institution") || null, p_programme_admitted: str(f, "programme_admitted") || null, p_detail: str(f, "detail") || null,
    p_verified: f.get("verified") === "on" });
  return error ? { error: friendly(error.message) } : done(kind === "clear" ? "Outcome removed." : "Outcome saved.");
}

export async function addExam(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const st = await studentByRoll(str(f, "roll"));
  if ("error" in st) return { error: st.error };
  const year = Number(str(f, "year"));
  if (!Number.isInteger(year) || year < 1990 || year > 2100) return { error: "Enter the year." };
  const { error } = await loose(db).rpc("save_exam_qualification", { p_org: org.id, p_student: st.id, p_exam: str(f, "exam"), p_exam_other: str(f, "exam_other") || null,
    p_year: year, p_reg: str(f, "reg") || null, p_verified: f.get("verified") === "on" });
  return error ? { error: friendly(error.message) } : done("Qualification added.");
}

export async function deleteExam(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("delete_exam_qualification", { p_id: Number(str(f, "id")) });
  return error ? { error: friendly(error.message) } : done("Removed.");
}

export async function saveReportConfig(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org, isHead } = await getCtx();
  if (!isHead) return { error: "Only the TPO head can change report settings." };
  const labels: Record<string, string> = {};
  for (const k of Object.keys(LABELS)) { const v = str(f, `l_${k}`); if (v && v !== LABELS[k]) labels[k] = v.slice(0, 200); }
  const { error } = await loose(db).rpc("save_report_config", { p_org: org.id, p_subtract_higher: f.get("subtract_higher") === "on", p_exclude_opted_out: f.get("exclude_opted_out") === "on", p_labels: labels });
  return error ? { error: friendly(error.message) } : done("Report settings saved.");
}
