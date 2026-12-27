import { getSession, getCurrentYear } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { untyped } from "@/lib/data/schedule";
import { DisciplineLog } from "@/components/discipline/discipline-ui";

type Incident = { id: number; occurred_on: string; category: string; description: string; action_taken: string | null; status: "open" | "closed";
  recorded_by: number | null; student: { full_name: string; photo_path: string | null; gender: string | null } | null; recorder: { full_name: string } | null };
type Enrolment = { student_id: number; section_id: number; student: { full_name: string } | null; section: { name: string; class: { name: string } | null } | null };

const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

// Discipline log (0249): the principal and class teachers record incidents; the principal,
// Management and the student's class teacher see them. The database decides who sees what.
export default async function DisciplinePage() {
  const denied = await guardTab("/dashboard/discipline");
  if (denied) return denied;
  const session = (await getSession())!;
  const db = await untyped();
  const year = await getCurrentYear();
  const isPrincipal = session.staffRole === "principal";
  const canRecord = isPrincipal || session.isClassTeacher;

  // the sections this person may record for: every section (principal) or the ones they class-teach
  let sectionIds: number[] | null = null;
  if (canRecord && !isPrincipal && year && session.staffId) {
    const { data } = await db.from("teacher_allotment").select("section_id").eq("staff_id", session.staffId).eq("academic_year_id", year.id).eq("is_class_teacher", true);
    sectionIds = [...new Set(((data ?? []) as { section_id: number }[]).map((r) => r.section_id))];
  }
  const enrolQuery = canRecord && year
    ? (() => {
        const q = db.from("student_enrollment").select("student_id, section_id, student:student_id(full_name, photo_path, gender), section:section_id(name, class:class_id(name))").eq("academic_year_id", year.id);
        return sectionIds ? q.in("section_id", sectionIds.length ? sectionIds : [0]).limit(500) : q.limit(5000);
      })()
    : Promise.resolve({ data: [] as Enrolment[] });

  const [{ data: rows }, { data: enr }] = await Promise.all([
    db.from("discipline_incident").select("id, occurred_on, category, description, action_taken, status, recorded_by, student:student_id(full_name, photo_path, gender), recorder:recorded_by(full_name)")
      .order("occurred_on", { ascending: false }).order("id", { ascending: false }).limit(200),
    enrolQuery,
  ]);
  const incidents = (rows ?? []) as unknown as Incident[];
  const students = ((enr ?? []) as unknown as Enrolment[])
    .map((e) => ({ id: e.student_id, label: `${e.student?.full_name ?? "Student"} ${e.section?.class?.name ?? ""}${e.section ? "-" + e.section.name : ""}` }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <DisciplineLog canRecord={canRecord} students={students} today={istToday()}
      rows={incidents.map((i) => ({ byId: i.recorded_by, id: i.id, on: i.occurred_on, category: i.category, description: i.description, action: i.action_taken, status: i.status, student: i.student?.full_name ?? "Student", photo: i.student?.photo_path ?? null, gender: i.student?.gender ?? null, by: i.recorder?.full_name ?? "staff",
        mine: isPrincipal || (canRecord && i.recorded_by === session.staffId) }))} />
  );
}
