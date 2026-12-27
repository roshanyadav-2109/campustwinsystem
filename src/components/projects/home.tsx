"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveCsv } from "@/components/accreditation/csv";
import { projectExport, saveOffering } from "@/app/dashboard/projects/actions";
import { day } from "@/components/graduation/bits";
import { PickOne } from "@/components/lead/pick";
import { usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note, PageHead, Select } from "@/ui/parts";
import { Choices, SidePanel } from "@/ui/kit";
import type { HomeOffering, ProjectHome } from "./types";
import { StaffName } from "@/ui/student-name";

const ROLE: Record<string, string> = { manager: "Run it", guide: "Guide", panel: "Review panel", reader: "View only", student: "" };
export const FORMATION = [{ value: "students", label: "Students" }, { value: "hod", label: "HoD or coordinator" }];
export const TOPICS = [{ value: "both", label: "Propose or pick a faculty topic" }, { value: "propose", label: "Propose their own" }, { value: "pick", label: "Pick a faculty topic" }];

// The projects a person runs, guides or reviews, as one table. A project opens its own page.
export function ProjectsHome({ list, create, canExport }: { list: HomeOffering[]; create: ProjectHome["create"]; canExport: boolean }) {
  const router = useRouter();
  const [open, setOpen] = usePanelOpen<string>(null);
  const { pending, run, problem, said, hush } = useAct();
  // NAAC / NBA list of projects: title, guide, students, domain (one row per group)
  const naac = () => run(async () => {
    const r = await projectExport(null);
    if (!r.ok) return r;
    saveCsv("Projects for NAAC and NBA.csv",
      ["Year", "Semester", "Course code", "Course", "Department", "Project", "Group", "Title", "Domain", "Industry project", "Company", "Guide", "Co-guide",
       "External guide", "Students", "Number of students", "Similarity %", "External examiner", "Status"],
      r.rows.map((x) => [x.year, x.semester, x.course_code, x.course, x.department ?? "", x.project, x.group, x.title ?? "", x.domain ?? "", x.industry ? "Yes" : "No",
        x.company ?? "", x.guide ?? "", x.co_guide ?? "", x.external_guide, x.students ?? "", x.student_count, x.similarity ?? "", x.examiner ?? "", x.status]));
    return { ok: true as const, message: `${r.rows.length} group${r.rows.length === 1 ? "" : "s"} downloaded.` };
  });
  const deps = [...new Set(list.map((o) => o.department).filter((d): d is string => !!d))].sort(), both = new Set(list.map((o) => o.status)).size > 1;
  return (
    <div>
      <PageHead title="Projects">
        {canExport && <Btn icon="download" disabled={pending} onClick={naac}>{pending ? "Preparing" : "Download for NAAC and NBA"}</Btn>}
        {create && <Btn kind="primary" icon="new" onClick={() => setOpen("new")}>Start a project</Btn>}
      </PageHead>
      {problem && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      <Records title="Projects" rows={list} rowKey={(o) => String(o.id)} name={(o) => o.title} none="No projects yet" page={25} onOpen={(k) => router.push(`/dashboard/projects/${k}`)}
        filters={[...(both ? [{ key: "status", label: "Status", all: "All", options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }], test: (o: HomeOffering, v: string) => o.status === v }] : []),
          ...(deps.length > 1 ? [{ key: "dep", label: "Department", all: "All", options: deps.map((d) => ({ value: d, label: d })), test: (o: HomeOffering, v: string) => o.department === v }] : [])]}
        cols={[{ head: "Project", cell: (o) => o.title, lead: true }, { head: "Course", cell: (o) => o.course, width: "22%" }, { head: "Semester ends", cell: (o) => day(o.ends_on), width: "12%" }, { head: "Coordinator", cell: (o) => (o.coordinator ? <StaffName id={o.coordinator_id} name={o.coordinator} /> : ""), width: "15%" },
          { head: "Groups", cell: (o) => o.groups, align: "r", width: "8%" }, { head: "Your part", cell: (o) => ROLE[o.role] ?? "", width: "11%" }, { head: "Status", cell: (o) => (o.status === "open" ? "Open" : "Closed"), width: "9%" }]} />
      {create && <SidePanel open={open === "new"} onClose={() => setOpen(null)} title="Start a project"><NewProject create={create} /></SidePanel>}
      <Notice said={said} onClose={hush} />
    </div>
  );
}

// Start a project for a curriculum course in a semester (HoD, dean or the office). The rest is set in the project's settings.
function NewProject({ create }: { create: NonNullable<ProjectHome["create"]> }) {
  const router = useRouter();
  const { pending, run, problem } = useAct();
  const [course, setCourse] = useState(""), [dept, setDept] = useState(""), [formation, setFormation] = useState("students"), [topics, setTopics] = useState("both");
  const courseDept = create.courses.find((c) => String(c.id) === course)?.department_id ?? null;
  const submit = (f: FormData) => {
    const n = (k: string, d: number) => { const v = Number(f.get(k)); return Number.isFinite(v) && v > 0 ? v : d; };
    let id: number | undefined;
    run(async () => {
      const r = await saveOffering(null, {
        course_id: Number(course), semester_id: Number(f.get("semester")), department_id: dept ? Number(dept) : courseDept,
        title: String(f.get("title") ?? ""), coordinator_id: null, section_ids: [], min_size: n("min", 1), max_size: n("max", 4),
        formation, topics, pref_count: n("prefs", 3), guide_capacity: n("capacity", 4), groups_by: "", topics_by: "", prefs_by: "", similarity_limit: 10, log_on: true,
      });
      if (r.ok) id = r.id;
      return r;
    }, () => { if (id) router.push(`/dashboard/projects/${id}?tab=settings`); });
  };
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <PickOne label="Course" placeholder="Course code or name" options={create.courses.map((c) => ({ value: String(c.id), label: c.label, help: c.kind === "project" ? undefined : c.kind }))} value={course} onChange={setCourse} />
      <Fld label="Semester" htmlFor="np-sem"><Select id="np-sem" name="semester" required defaultValue={String(create.semesters.find((s) => s.current)?.id ?? "")}><option value="" disabled>Choose</option>{create.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Fld>
      <Fld label="Name" htmlFor="np-title"><Input id="np-title" name="title" required maxLength={120} placeholder="Major project 2026-27" /></Fld>
      <Fld label="Department" hint="Its head of department confirms guides" htmlFor="np-dept"><Select id="np-dept" value={dept || (courseDept ? String(courseDept) : "")} onChange={(e) => setDept(e.target.value)} required={!create.any_department}>
        <option value="">{create.any_department ? "The course's department" : "Choose"}</option>{create.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Fld>
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Smallest group" htmlFor="np-min"><Input id="np-min" name="min" type="number" min={1} max={10} defaultValue={2} required /></Fld>
        <Fld label="Largest group" htmlFor="np-max"><Input id="np-max" name="max" type="number" min={1} max={10} defaultValue={4} required /></Fld>
        <Fld label="Guide choices" htmlFor="np-prefs"><Input id="np-prefs" name="prefs" type="number" min={1} max={5} defaultValue={3} required /></Fld>
        <Fld label="Groups per guide" htmlFor="np-cap"><Input id="np-cap" name="capacity" type="number" min={1} max={30} defaultValue={4} required /></Fld>
      </div>
      <Fld label="Who forms groups"><Choices label="Who forms groups" value={formation} onChange={([v]) => setFormation(v)} options={FORMATION} /></Fld>
      <Fld label="Students choose a topic"><Choices label="Students choose a topic" value={topics} onChange={([v]) => setTopics(v)} options={TOPICS} /></Fld>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !course}>{pending ? "Starting" : "Start the project"}</Btn>
    </form>
  );
}
