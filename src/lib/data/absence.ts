import { createClient } from "@/lib/supabase/server";
import { acad, attach } from "@/lib/acad-db";

export type AbsenceNotice = {
  id: number;
  on_date: string;
  reason: string | null;
  status: string;
  studentName: string;
  photo: string | null;
  gender: string | null;
};

// Absence notices for the CURRENT session only (RLS: own children, or staff
// sections). Nothing from past years — a notice is valid per session.
export async function getAbsenceNotices(): Promise<AbsenceNotice[]> {
  const supabase = await createClient();
  const { data: year } = await supabase.from("academic_year").select("id").eq("is_current", true).single();
  let query = acad(supabase)
    .from("absence_notice")
    .select("id, on_date, reason, status, student_id")
    .order("on_date", { ascending: false })
    .limit(80);
  if (year) query = query.eq("academic_year_id", year.id);
  const { data } = await query;
  await attach(supabase, data ?? [], "student_id", "student", "student", "full_name, photo_path, gender");
  return (data ?? []).map((n) => {
    const st = (n as unknown as { student: unknown }).student as { full_name: string; photo_path: string | null; gender: string | null } | null;
    return {
    id: n.id,
    on_date: n.on_date,
    reason: n.reason,
    status: n.status,
    studentName: st?.full_name ?? "—",
    photo: st?.photo_path ?? null,
    gender: st?.gender ?? null,
    };
  });
}
