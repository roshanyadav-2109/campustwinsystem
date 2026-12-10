"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { saveCsv } from "@/components/accreditation/csv";
import { projectExport, saveOffering } from "@/app/dashboard/projects/actions";
import { Msg, useRun } from "./shared";
import type { ProjectHome } from "./types";

// Start a project for a curriculum course in a semester (HoD, dean or the office). The rest is set in the project's Settings.
export function NewProject({ create }: { create: NonNullable<ProjectHome["create"]> }) {
  const router = useRouter();
  const { pending, msg, run } = useRun();
  const [course, setCourse] = useState("");
  const [dept, setDept] = useState("");
  const courseDept = create.courses.find((c) => String(c.id) === course)?.department_id ?? null;
  const submit = (f: FormData) => {
    const n = (k: string, d: number) => { const v = Number(f.get(k)); return Number.isFinite(v) && v > 0 ? v : d; };
    run(() => saveOffering(null, {
      course_id: Number(f.get("course")), semester_id: Number(f.get("semester")), department_id: dept ? Number(dept) : courseDept,
      title: String(f.get("title") ?? ""), coordinator_id: null, section_ids: [], min_size: n("min", 1), max_size: n("max", 4),
      formation: String(f.get("formation")), topics: String(f.get("topics")), pref_count: n("prefs", 3), guide_capacity: n("capacity", 4),
      groups_by: "", topics_by: "", prefs_by: "", similarity_limit: 10, log_on: true,
    }), (r) => { if (r.ok && r.id) router.push(`/dashboard/projects/${r.id}?tab=settings`); });
  };
  return (
    <form action={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Course" htmlFor="np-course">
          <Select id="np-course" name="course" required value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="" disabled>Choose</option>
            {create.courses.map((c) => <option key={c.id} value={c.id}>{c.label}{c.kind === "project" ? "" : ` (${c.kind})`}</option>)}
          </Select>
        </Field>
        <Field label="Semester" htmlFor="np-sem">
          <Select id="np-sem" name="semester" required defaultValue={String(create.semesters.find((s) => s.current)?.id ?? "")}>
            <option value="" disabled>Choose</option>
            {create.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Name" htmlFor="np-title">
          <Input id="np-title" name="title" required maxLength={120} placeholder="Major project 2026-27" />
        </Field>
        <Field label="Department" htmlFor="np-dept" hint="Its head of department confirms guides.">
          <Select id="np-dept" value={dept || (courseDept ? String(courseDept) : "")} onChange={(e) => setDept(e.target.value)} required={!create.any_department}>
            <option value="">{create.any_department ? "The course's department" : "Choose"}</option>
            {create.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Smallest group" htmlFor="np-min"><Input id="np-min" name="min" type="number" min={1} max={10} defaultValue={2} required /></Field>
          <Field label="Largest group" htmlFor="np-max"><Input id="np-max" name="max" type="number" min={1} max={10} defaultValue={4} required /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Guide choices" htmlFor="np-prefs"><Input id="np-prefs" name="prefs" type="number" min={1} max={5} defaultValue={3} required /></Field>
          <Field label="Groups per guide" htmlFor="np-cap"><Input id="np-cap" name="capacity" type="number" min={1} max={30} defaultValue={4} required /></Field>
        </div>
        <Field label="Who forms groups" htmlFor="np-form">
          <Select id="np-form" name="formation" required defaultValue="students">
            <option value="students">Students form groups</option>
            <option value="hod">HoD or coordinator assigns</option>
          </Select>
        </Field>
        <Field label="Topics" htmlFor="np-topics">
          <Select id="np-topics" name="topics" required defaultValue="both">
            <option value="both">Students propose or pick a faculty topic</option>
            <option value="propose">Students propose their own</option>
            <option value="pick">Students pick a faculty topic</option>
          </Select>
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Starting" : "Start project"}</Button>
        <Msg msg={msg} />
      </div>
    </form>
  );
}

// NAAC / NBA list of projects: title, guide, students, domain (one row per group)
export function ExportProjects() {
  const { pending, msg, run } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(async () => {
        const r = await projectExport(null);
        if (!r.ok) return r;
        saveCsv("Projects for NAAC and NBA.csv",
          ["Year", "Semester", "Course code", "Course", "Department", "Project", "Group", "Title", "Domain", "Industry project", "Company", "Guide", "Co-guide",
           "External guide", "Students", "Number of students", "Similarity %", "External examiner", "Status"],
          r.rows.map((x) => [x.year, x.semester, x.course_code, x.course, x.department ?? "", x.project, x.group, x.title ?? "", x.domain ?? "", x.industry ? "Yes" : "No",
            x.company ?? "", x.guide ?? "", x.co_guide ?? "", x.external_guide, x.students ?? "", x.student_count, x.similarity ?? "", x.examiner ?? "", x.status]));
        return { ok: true, message: `${r.rows.length} group${r.rows.length === 1 ? "" : "s"} downloaded.` };
      })}>{pending ? "Preparing" : "Download for NAAC/NBA"}</Button>
      <Msg msg={msg} />
    </span>
  );
}
