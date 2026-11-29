import { getSession, getCurrentYear } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { untyped } from "@/lib/data/schedule";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status";
import { CATEGORY_LABEL, IncidentClose, IncidentForm } from "@/components/discipline/discipline-ui";

type Incident = { id: number; occurred_on: string; category: string; description: string; action_taken: string | null; status: "open" | "closed";
  recorded_by: number | null; student: { full_name: string } | null; recorder: { full_name: string } | null };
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
        const q = db.from("student_enrollment").select("student_id, section_id, student:student_id(full_name), section:section_id(name, class:class_id(name))").eq("academic_year_id", year.id);
        return sectionIds ? q.in("section_id", sectionIds.length ? sectionIds : [0]).limit(500) : q.limit(5000);
      })()
    : Promise.resolve({ data: [] as Enrolment[] });

  const [{ data: rows }, { data: enr }] = await Promise.all([
    db.from("discipline_incident").select("id, occurred_on, category, description, action_taken, status, recorded_by, student:student_id(full_name), recorder:recorded_by(full_name)")
      .order("occurred_on", { ascending: false }).order("id", { ascending: false }).limit(200),
    enrolQuery,
  ]);
  const incidents = (rows ?? []) as unknown as Incident[];
  const students = ((enr ?? []) as unknown as Enrolment[])
    .map((e) => ({ id: e.student_id, label: `${e.student?.full_name ?? "Student"} · ${e.section?.class?.name ?? ""}${e.section ? "-" + e.section.name : ""}` }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const open = incidents.filter((i) => i.status === "open").length;

  return (
    <div>
      <PageHeader title="Discipline" description={isPrincipal || session.staffRole === "management" ? `Incidents across the school. ${open} open.` : "Incidents for students of your class."} />
      <div className={canRecord ? "grid gap-5 lg:grid-cols-[1fr_380px]" : ""}>
        <Card>
          <CardHeader title="Incidents" />
          <CardBody className="space-y-3 pt-1">
            {incidents.length === 0 ? <EmptyState title="No incidents recorded" hint="Incidents recorded by the principal or class teachers appear here." /> : incidents.map((i) => (
              <div key={i.id} className="rounded-md border border-hair bg-surface p-3">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-semibold text-ink-900">{i.student?.full_name ?? "Student"}</span>
                  <span className="text-ink-500">{CATEGORY_LABEL[i.category] ?? i.category} · {i.occurred_on}</span>
                  <StatusPill status={i.status === "open" ? "watch" : "flat"}>{i.status === "open" ? "Open" : "Closed"}</StatusPill>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-[14px] text-ink-900">{i.description}</p>
                {i.action_taken && <p className="mt-1 text-[13px] text-ink-700"><span className="font-medium">Action:</span> {i.action_taken}</p>}
                <p className="mt-1 text-[12px] text-ink-500">Recorded by {i.recorder?.full_name ?? "staff"}</p>
                {(isPrincipal || (canRecord && i.recorded_by === session.staffId)) && <IncidentClose id={i.id} status={i.status} action={i.action_taken} />}
              </div>
            ))}
          </CardBody>
        </Card>
        {canRecord && (
          <Card>
            <CardHeader title="Record an incident" />
            <CardBody className="pt-1">{students.length ? <IncidentForm students={students} today={istToday()} /> : <p className="text-[13px] text-ink-500">No students to choose from this year.</p>}</CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
