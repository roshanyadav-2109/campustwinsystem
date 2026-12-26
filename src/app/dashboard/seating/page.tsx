import { attachRows, exam } from "@/lib/exam-db";
import { guardTab } from "@/lib/access";
import { getSession, getCurrentYear } from "@/lib/session";
import { isExams } from "@/lib/roles";
import { istToday } from "@/lib/clock";
import { EmptyState } from "@/components/ui/empty";
import { createClient } from "@/lib/supabase/server";
import { SeatingDesk, type Duty, type RoomRow, type Accommodation, type HrDutyStatus } from "@/components/exams/seating";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Exam rooms, seating plans and invigilation duties.
export default async function SeatingPage({ searchParams }: { searchParams: SP }) {
  const denied = await guardTab("/dashboard/seating");
  if (denied) return denied;
  const [session, year, sp] = await Promise.all([getSession(), getCurrentYear(), searchParams]);
  if (!session || !isExams(session) || !year) return <EmptyState art="no-access" title="For the exam cell" />;
  const supabase = await createClient();
  const [{ data: rooms }, { data: ses }] = await Promise.all([
    exam(supabase).from("exam_room" as never).select("id, name, capacity, active, special").order("sort").order("name"),
    exam(supabase).from("exam_session" as never).select("id, name").eq("academic_year_id", year.id).order("created_at", { ascending: false }),
  ]);
  const sessions = (ses ?? []) as unknown as { id: number; name: string }[];
  const sessionId = Number(one(sp.session)) || sessions[0]?.id || 0;
  const { data: duties } = sessionId ? await exam(supabase).from("exam_duty" as never).select("id, exam_date, starts_at, role, room:exam_room!room_id(name), staff_id").eq("session_id", sessionId).order("exam_date").order("starts_at").limit(2000) : { data: [] };
  const [{ data: teachers }, { data: acc }, { data: hrStatus }] = await Promise.all([
    supabase.from("staff").select("id, full_name").in("role", ["subject_teacher", "class_teacher"]).order("full_name"),
    exam(supabase).from("exam_accommodation" as never).select("id, session_id, scribe, scribe_name, extra_minutes, note, student_id").or(sessionId ? `session_id.is.null,session_id.eq.${sessionId}` : "session_id.is.null").limit(500),
    // 0934: exam pay is in Eternity HR; this page only shows whether the duties went there
    sessionId ? supabase.rpc("exam_duties_hr_status" as never, { p_session: sessionId } as never) : Promise.resolve({ data: null }),
  ]);
  await Promise.all([attachRows(supabase, duties ?? [], "staff_id", "staff", "staff", "full_name"),
    attachRows(supabase, acc ?? [], "student_id", "student", "student", "full_name, admission_no, photo_path, gender")]);
  const { data: leaveClash } = sessionId ? await supabase.rpc("duties_on_leave" as never, { p_session: sessionId } as never) : { data: [] };
  const { count: seated } = sessionId ? await exam(supabase).from("exam_seat" as never).select("id", { count: "exact", head: true }).eq("session_id", sessionId) : { count: 0 };
  return (
    <SeatingDesk key={sessionId} rooms={(rooms ?? []) as unknown as RoomRow[]} sessions={sessions} sessionId={sessionId} sessionName={sessions.find((s) => s.id === sessionId)?.name ?? ""} seated={seated ?? 0} school={session.school.name}
      duties={(duties ?? []) as unknown as Duty[]} teachers={((teachers ?? []) as { id: number; full_name: string }[]).map((t) => ({ id: t.id, name: t.full_name }))} today={istToday()}
      accommodations={(acc ?? []) as unknown as Accommodation[]} hrStatus={(hrStatus ?? null) as unknown as HrDutyStatus} onLeave={(leaveClash ?? []) as unknown as { duty_id: number; staff_name: string; exam_date: string }[]} />
  );
}
