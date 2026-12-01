import { createClient } from "@/lib/supabase/server";
import { exam } from "@/lib/exam-db";
import { getSession } from "@/lib/session";

// The school-wide numbers read the whole year's marks and attendance (well over 100,000 rows), so one
// answer is kept for a minute per institution and year in this server copy. Only an answer the database
// actually gave (to the principal or office) is kept; anyone else gets nothing back and nothing is stored.
type Overview = Awaited<ReturnType<typeof readSchoolOverview>>;
const overviewKept = new Map<string, { at: number; value: Overview }>();
export async function getSchoolOverview(yearId: number) {
  const session = await getSession();
  if (!session?.isAdminScope) return readSchoolOverview(yearId);
  const key = `${session?.schoolId ?? 0}:${yearId}`;
  const hit = overviewKept.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = await readSchoolOverview(yearId);
  if (value.found) {
    overviewKept.set(key, { at: Date.now(), value });
    if (overviewKept.size > 200) overviewKept.delete(overviewKept.keys().next().value as string);
  }
  return value;
}

async function readSchoolOverview(yearId: number) {
  const supabase = await createClient();
  const [{ data: ov }, { data: cls }] = await Promise.all([
    supabase.rpc("school_overview", { p_year: yearId }),
    supabase.rpc("class_overview", { p_year: yearId }),
  ]);
  const o = (Array.isArray(ov) ? ov[0] : ov) as
    | { students: number; avg_percent: number | null; attendance_pct: number | null; slippage: number }
    | undefined;
  return {
    found: !!o,
    students: Number(o?.students ?? 0),
    avg: o?.avg_percent == null ? null : Number(o.avg_percent),
    attendancePct: o?.attendance_pct == null ? null : Number(o.attendance_pct),
    slippage: Number(o?.slippage ?? 0),
    classes: (cls ?? []).map((c: { class_id: number; class_name: string; class_level: number; avg_percent: number; students: number }) => ({
      id: c.class_id, name: c.class_name, level: c.class_level,
      avg: c.avg_percent == null ? null : Number(c.avg_percent), students: Number(c.students),
    })),
  };
}

// Admin counts for the office dashboard, incl. results awaiting release.
export async function getOfficeStats(yearId: number) {
  const supabase = await createClient();
  const [students, staff, allot, released, draft] = await Promise.all([
    supabase.from("student_enrollment").select("id", { count: "exact", head: true }).eq("academic_year_id", yearId),
    supabase.from("staff").select("id", { count: "exact", head: true }),
    supabase.from("teacher_allotment").select("id", { count: "exact", head: true }).eq("academic_year_id", yearId),
    exam(supabase).from("assessment").select("id", { count: "exact", head: true }).eq("academic_year_id", yearId).eq("is_published", true),
    exam(supabase).from("assessment").select("id", { count: "exact", head: true }).eq("academic_year_id", yearId).eq("is_published", false),
  ]);
  return {
    students: students.count ?? 0,
    staff: staff.count ?? 0,
    allotments: allot.count ?? 0,
    released: released.count ?? 0,
    draft: draft.count ?? 0,
  };
}
