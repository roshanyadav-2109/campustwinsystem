"use client";
import { useRouter } from "next/navigation";
import { saveCsv } from "@/components/accreditation/csv";
import { exportRows } from "@/app/dashboard/certification-courses/actions";
import { usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { Btn, Note, PageHead } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import { CourseForm } from "./course-form";
import { MODE, dmy, type CcCourse, type CcHome } from "./types";
import { StaffName } from "@/ui/student-name";

const STATE: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed" };

// Staff home: the courses they run or read, a button to start one, the NAAC list. A course opens its own page.
export function StaffCertCourses({ courses, create, canExport }: { courses: CcCourse[]; create: CcHome["create"]; canExport: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = usePanelOpen<string>(null);
  const { pending, run, problem, said, hush } = useAct();
  // NAAC / NBA list: value-added courses offered, hours, students enrolled and completed
  const naac = () => run(async () => {
    const r = await exportRows();
    if (!r.ok) return r;
    saveCsv("Value-added courses for NAAC.csv", ["Course", "Department", "Mode", "Hours", "Starts", "Ends", "Coordinator", "Seats", "Fee", "Credits", "Status", "Applied", "Enrolled", "Completed", "Certificates issued"],
      r.rows.map((x) => [x.title, x.department ?? "", MODE[x.mode] ?? x.mode, x.hours, x.starts_on ?? "", x.ends_on ?? "", x.coordinator ?? "", x.seats ?? "", x.fee ?? "", x.credits ?? "", x.status, x.applied, x.enrolled, x.completed, x.certificates]));
    return { ok: true as const, message: `${r.rows.length} course${r.rows.length === 1 ? "" : "s"} downloaded.` };
  });
  const deps = [...new Set(courses.map((c) => c.department ?? "Whole institution"))].sort(), states = [...new Set(courses.map((c) => c.status))];
  return (
    <div>
      <PageHead title="Certification courses">
        {canExport && <Btn icon="download" disabled={pending} onClick={naac}>{pending ? "Preparing" : "Download for NAAC"}</Btn>}
        {create && <Btn kind="primary" icon="new" onClick={() => setAdding("new")}>New course</Btn>}
      </PageHead>
      {problem && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      <Records title="Certification courses" rows={courses} rowKey={(c) => String(c.id)} name={(c) => c.title} none="No course yet" page={25} onOpen={(k) => router.push(`/dashboard/certification-courses/${k}`)}
        filters={[...(states.length > 1 ? [{ key: "status", label: "Status", all: "All", options: states.map((s) => ({ value: s, label: STATE[s] })), test: (c: CcCourse, v: string) => c.status === v }] : []),
          ...(deps.length > 1 ? [{ key: "dep", label: "Department", all: "All", options: deps.map((d) => ({ value: d, label: d })), test: (c: CcCourse, v: string) => (c.department ?? "Whole institution") === v }] : [])]}
        cols={[{ head: "Course", cell: (c) => c.title, lead: true }, { head: "Department", cell: (c) => c.department ?? "Whole institution", width: "17%" }, { head: "Coordinator", cell: (c) => (c.coordinator ? <StaffName id={c.coordinator_id} name={c.coordinator} /> : ""), width: "15%" }, { head: "Starts", cell: (c) => dmy(c.starts_on), width: "10%" }, { head: "Hours", cell: (c) => Number(c.hours), align: "r", width: "7%" },
          { head: "Students", cell: (c) => `${c.enrolled}${c.seats ? ` of ${c.seats}` : ""}`, align: "r", width: "10%" }, { head: "Status", cell: (c) => (c.pending > 0 ? <State kind="act" word={`${c.pending} to decide`} /> : c.waiting > 0 ? `${c.waiting} waiting` : STATE[c.status]), width: "13%" }]} />
      {create && <SidePanel open={adding === "new"} onClose={() => setAdding(null)} title="New certification course"><CourseForm opts={create} onSaved={(id) => { setAdding(null); if (id) router.push(`/dashboard/certification-courses/${id}`); }} /></SidePanel>}
      <Notice said={said} onClose={hush} />
    </div>
  );
}
