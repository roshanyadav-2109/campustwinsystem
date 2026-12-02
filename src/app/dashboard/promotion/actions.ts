"use server";
import { revalidatePath } from "next/cache";
import { refreshReference } from "@/lib/data/reference";
import { createClient } from "@/lib/supabase/server";

export type PromotionDecision = {
  student_id: number;
  outcome: "promoted" | "retained" | "transferred" | "graduated";
  to_section_id?: number | null;
  remark?: string;
};

// Apply a batch of promotion decisions for a class (office/admin only, enforced
// by the commit_promotion RPC). Creates next-year enrollments, marks TC/alumni,
// and records every outcome for the principal/class-teacher summary.
export async function commitPromotion(input: { fromYear: number; toYear: number; rows: PromotionDecision[] }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("commit_promotion", {
    p_from_year: input.fromYear,
    p_to_year: input.toYear,
    p_rows: input.rows,
  });
  if (error) return { ok: false as const, error: error.message };
  refreshReference(); // school years are in the shared reference copy
  revalidatePath("/dashboard/promotion");
  revalidatePath("/dashboard/students");
  return { ok: true as const, count: Number(data ?? 0) };
}

// Create a new academic session (office/admin only, enforced by RLS). Added as
// a non-current year so the office can then promote the cohort into it.
export async function createAcademicYear(input: { name: string; startDate: string; endDate: string }) {
  const supabase = await createClient();
  const name = input.name.trim();
  if (!name || !input.startDate || !input.endDate) return { ok: false as const, error: "All fields are required" };
  const { error } = await supabase.from("academic_year").insert({
    name, start_date: input.startDate, end_date: input.endDate, is_current: false,
  });
  if (error) return { ok: false as const, error: error.message };
  refreshReference();
  revalidatePath("/dashboard/promotion");
  return { ok: true as const };
}

// Schools (0252): the class teacher recommends each student's outcome for their own class.
export async function recommendPromotion(input: { fromYear: number; toYear: number; rows: { student_id: number; outcome: PromotionDecision["outcome"]; remark?: string }[] }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("recommend_promotion" as never, { p_from_year: input.fromYear, p_to_year: input.toYear, p_rows: input.rows } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not save the recommendations. Try again." };
  revalidatePath("/dashboard/promotion");
  return { ok: true as const, count: Number(data ?? 0) };
}

// Schools (0252): the principal approves the class teacher's recommendations, or returns them with a note.
export async function decidePromotion(ids: number[], approve: boolean, note?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_promotion" as never, { p_ids: ids, p_approve: approve, p_note: note ?? null } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard/promotion");
  return { ok: true as const, count: Number(data ?? 0) };
}

// "Start the new year" (0802): the database checks who may, that promotion is finished, that the screen is not stale
// (from must still be the current year, to the very next one) and that warnings were accepted (force).
export async function startNewYear(input: { fromYear: number; toYear: number; force: boolean }) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("year_switch_start" as never, { p_from: input.fromYear, p_to: input.toYear, p_force: !!input.force } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not start the new year. Try again; nothing was changed." };
  refreshReference(); // every page reads the current year from the shared reference copy
  revalidatePath("/dashboard", "layout");
  return { ok: true as const };
}

// CampusTwin Support only, the same day (0802).
export async function undoYearSwitch(input: { switchId: number; reason: string }) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("year_switch_undo" as never, { p_switch: input.switchId, p_reason: input.reason.trim().slice(0, 300) } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not undo. Try again." };
  refreshReference();
  revalidatePath("/dashboard", "layout");
  return { ok: true as const };
}
