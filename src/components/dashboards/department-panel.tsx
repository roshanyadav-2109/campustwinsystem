// The home part of a Head of Department, Dean or Programme Coordinator: what waits for them, what needs attention, then the
// decisions themselves and how their department is doing. Counts come through the database's scope rules, so they only ever cover
// the person's own area (0251, 1012). Stands inside the teacher's home, or alone for a head who does not teach.
import { Suspense } from "react";
import { DepartmentDetail, DepartmentNumbers, DepartmentAttention } from "@/components/dashboards/higher-ed/panels";
import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/session";
import { CiaSignoff } from "@/components/dashboards/cia-signoff";
import { LeaveSteps, type LeaveStep } from "@/components/dashboards/leave-steps";
import { Lines, Row, Tile, Wait } from "@/components/lead/parts";

type Cia = { section_id: number; section_label: string; subject_id: number; subject_name: string; signed: boolean };

/** What waits for a head of department, dean or programme coordinator, and the lists behind it (also read by src/phone/home/teacher.tsx). */
export async function readDepartment(session: Session) {
  const supabase = await createClient();
  const { data: sem } = await supabase.from("semester" as never).select("id").eq("is_current", true).maybeSingle();
  const semId = (sem as unknown as { id: number } | null)?.id ?? 0;
  const [{ data: secs }, { count: waiting }, { data: queue }, { data: leaveSteps }, { data: cia }] = await Promise.all([
    supabase.rpc("my_scope_sections" as never),
    supabase.schema("acad" as never).from("course_registration" as never).select("id", { count: "exact", head: true }).eq("semester_id", semId).eq("status", "registered"),
    supabase.rpc("my_relaxation_queue" as never),
    supabase.rpc("my_leave_steps" as never),
    semId ? supabase.rpc("cia_signoff_status" as never, { p_semester: semId } as never) : Promise.resolve({ data: [] }),
  ]);
  const sections = (secs ?? []) as unknown as { id: number; label: string }[];
  const marks = (cia ?? []) as unknown as Cia[], leave = (leaveSteps ?? []) as unknown as LeaveStep[];
  const what = session.accessTypes.includes("dean") ? "faculty" : session.accessTypes.includes("dept_head") ? "department" : "programme";
  return { what, semId, sections, marks, leave, lines: [
    { key: "leave", label: "Staff leave to recommend", n: leave.length, href: "#staff-leave" },
    { key: "cia", label: "Internal marks to sign off", n: marks.filter((m) => !m.signed).length, href: "#sign-off" },
    { key: "choices", label: "Course choices to approve", n: waiting ?? 0, href: "/dashboard/courses" },
    { key: "relax", label: "Attendance relaxations to decide", n: ((queue ?? []) as unknown[]).length, href: "/dashboard/relaxations" },
  ] };
}

export async function DepartmentPanel({ session }: { session: Session }) {
  const { what, semId, sections, marks, leave, lines } = await readDepartment(session);
  return (
    <>
      <Row>
        <Tile title={`Waiting for you in your ${what}`} size="c7">
          <Lines none="All caught up" items={lines} />
        </Tile>
        <Tile title="Needs attention" size="c5"><DepartmentAttention /></Tile>
      </Row>
      <LeaveSteps rows={leave} />
      <CiaSignoff semesterId={semId} rows={marks} />
      <Suspense fallback={<Wait h={300} />}><DepartmentDetail /></Suspense>
      <Suspense fallback={<Wait h={300} />}><DepartmentNumbers dean={session.accessTypes.includes("dean")} sections={sections.map((s) => s.label)} /></Suspense>
    </>
  );
}
