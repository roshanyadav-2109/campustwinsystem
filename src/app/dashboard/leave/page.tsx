import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { attach } from "@/lib/acad-db";
import { getDashT } from "@/i18n/server";
import { StaffLeave } from "@/components/lead/leave-staff";
import { StudentLeave } from "@/components/student/leave";
import { readAttendance, todayIST } from "@/components/dashboards/student/home-data";
import { getMyChildren } from "@/lib/data/analytics";
import { getAbsenceNotices } from "@/lib/data/absence";
import { guardTab } from "@/lib/access";

export default async function LeavePage() {
  const denied = await guardTab("/dashboard/leave");
  if (denied) return denied;
  const session = (await getSession())!;
  const supabase = await createClient();
  const { t } = await getDashT();
  const isOwner = session.role === "student" || session.role === "guardian";
  const isGuardian = session.role === "guardian";
  const higherEd = !!session.school.higherEd;

  const [{ data: rowsRaw }, notices, children] = await Promise.all([
    supabase.schema("acad" as never).from("leave_application" as never)
      .select("id, from_date, to_date, reason, status, kind, file_key, student_id, decision_note")
      .order("created_at", { ascending: false }),
    getAbsenceNotices(),
    isGuardian ? getMyChildren() : Promise.resolve([]),
  ]);
  if (rowsRaw) await attach(supabase, rowsRaw, "student_id", "student", "student", "full_name, photo_path, gender");
  const rowsAll = (rowsRaw ?? null) as unknown as { id: number; from_date: string; to_date: string; reason: string; status: string; kind: string; file_key: string | null; decision_note: string | null; student: { full_name: string; photo_path: string | null; gender: string | null } | null }[] | null;

  // students and parents: their own page, the requests as one table and the form in the side panel
  if (isOwner) {
    const students = isGuardian ? children.map((c) => ({ id: c.id, full_name: c.full_name })) : higherEd && session.role === "student" && session.studentId ? [{ id: session.studentId, full_name: session.fullName || "Me" }] : [];
    // the attendance the leave touches, for each student leave can be asked for
    const attendance = Object.fromEntries(await Promise.all(students.map(async (c) => [c.id, await readAttendance(c.id, session.schoolId, higherEd).catch(() => null)] as const)));
    return (
      <StudentLeave title={t("nav.leave")} higherEd={higherEd} guardian={isGuardian} students={students} notices={notices} today={todayIST()} attendance={attendance}
        leaves={(rowsAll ?? []).map((l) => ({ id: l.id, student: l.student?.full_name ?? "", photo: l.student?.photo_path ?? null, gender: l.student?.gender ?? null, from: l.from_date, to: l.to_date, reason: l.reason, status: l.status, kind: l.kind, proof: l.file_key ? l.file_key.split(".").pop() ?? "pdf" : null, note: l.decision_note }))} />
    );
  }

  return (
    <StaffLeave title={t("leave.title")} higherEd={higherEd} today={todayIST()} notices={notices}
      leaves={(rowsAll ?? []).map((l) => ({ id: l.id, student: l.student?.full_name ?? "Student", photo: l.student?.photo_path ?? null, gender: l.student?.gender ?? null, from: l.from_date, to: l.to_date, reason: l.reason, status: l.status, kind: l.kind, proof: !!l.file_key, note: l.decision_note }))} />
  );
}
