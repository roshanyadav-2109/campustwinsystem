"use server";
import { hw } from "@/lib/words";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentYear, getSession } from "@/lib/session";
import { canSetUp } from "@/lib/roles";

// Parent sign-up codes (0511): the head, the office or the IT coordinator makes a one-time code per student; the slip shows
// it once, with a QR. The database checks who may and keeps only a hash of each code.

export type NewCode = { student_id: number; full_name: string; admission_no: string; class_label: string | null; code: string; expires_at: string };
type Fail = { ok: false; error: string };
const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, "").slice(0, 200);

async function allowed() {
  const s = await getSession();
  return !!s && (canSetUp(s) || s.isHead);
}

export async function studentsOfSection(sectionId: number): Promise<{ ok: true; students: { id: number; full_name: string; admission_no: string; roll_no: number | null; photo_path: string | null; gender: string | null }[] } | Fail> {
  if (!(await allowed())) return { ok: false, error: "Only the head, the office or the IT coordinator can do this." };
  if (!Number.isInteger(sectionId) || sectionId <= 0) return { ok: false, error: "Choose a class." };
  const year = await getCurrentYear();
  if (!year) return { ok: false, error: await hw("There is no current school year.") };
  const supabase = await createClient();
  const { data, error } = await supabase.from("student_enrollment")
    .select("roll_no, student:student_id(id, full_name, admission_no, status, photo_path, gender)")
    .eq("section_id", sectionId).eq("academic_year_id", year.id).order("roll_no", { ascending: true, nullsFirst: false }).limit(300);
  if (error) return { ok: false, error: "The class list couldn't be loaded." };
  const students = ((data ?? []) as unknown as { roll_no: number | null; student: { id: number; full_name: string; admission_no: string; status: string; photo_path: string | null; gender: string | null } | null }[])
    .filter((r) => r.student && r.student.status === "active")
    .map((r) => ({ id: r.student!.id, full_name: r.student!.full_name, admission_no: r.student!.admission_no, roll_no: r.roll_no, photo_path: r.student!.photo_path, gender: r.student!.gender }));
  return { ok: true, students };
}

export async function issueCodes(studentIds: number[], days: number): Promise<{ ok: true; codes: NewCode[] } | Fail> {
  if (!(await allowed())) return { ok: false, error: "Only the head, the office or the IT coordinator can make parent codes." };
  const ids = [...new Set((studentIds ?? []).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
  if (!ids.length) return { ok: false, error: "Choose at least one student." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("parent_code_issue" as never, { p_students: ids, p_days: Math.min(Math.max(Math.round(days) || 14, 1), 30) } as never);
  if (error) return { ok: false, error: plain(error.message) };
  revalidatePath("/dashboard/settings/parent-codes");
  return { ok: true, codes: (data ?? []) as unknown as NewCode[] };
}

export async function revokeCode(id: number): Promise<{ ok: true } | Fail> {
  if (!(await allowed())) return { ok: false, error: "Not allowed." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("parent_code_revoke" as never, { p_id: id } as never);
  if (error) return { ok: false, error: plain(error.message) };
  revalidatePath("/dashboard/settings/parent-codes");
  return { ok: true };
}
