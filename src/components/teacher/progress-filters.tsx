"use client";
// Progress filters: the same choices and addresses as before (a subject or exam that no longer fits is dropped by the page).
import { usePathname, useSearchParams } from "next/navigation";
import { useNavigate } from "@/components/nav-progress";
import { Filter, FilterBar } from "@/ui/parts";
import type { ClassOpt, SectionMeta, SubjectOpt, YearOpt } from "@/lib/data/scope";

export function ProgressFilters({ years, classes, sectionMeta, subjects, exams, examName, students, yearId, classId, sectionId, subjectId, higherEd }: {
  years: YearOpt[]; classes: ClassOpt[]; sectionMeta: SectionMeta[]; subjects: SubjectOpt[]; exams: string[]; examName: string | null; students: { id: number; name: string }[];
  yearId: number; classId: number; sectionId: number | null; subjectId: number | null; higherEd: boolean;
}) {
  const navigate = useNavigate(), path = usePathname(), params = useSearchParams();
  const go = (x: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    next.delete("studentId"); next.delete("show");
    for (const [k, v] of Object.entries(x)) if (v) next.set(k, v); else next.delete(k);
    navigate(`${path}?${next.toString()}`);
  };
  const here = sectionMeta.filter((s) => s.classId === classId);
  const all = { value: "", label: "All" };
  return (
    <FilterBar label="Progress filters" clear={subjectId || examName ? () => go({ subject: "", exam: "" }) : undefined}>
      <Filter label="Year" value={String(yearId)} changed={!years.find((y) => y.id === yearId)?.is_current} onChange={(v) => go({ year: v })} options={years.map((y) => ({ value: String(y.id), label: y.name }))} />
      <Filter label="Class" value={String(classId)} onChange={(v) => go({ class: v, section: "" })} options={classes.map((c) => ({ value: String(c.id), label: c.name }))} />
      <Filter label="Section" value={sectionId ? String(sectionId) : ""} onChange={(v) => go(v ? { section: v, class: "" } : { class: String(classId), section: "" })} options={[all, ...here.map((s) => ({ value: String(s.id), label: s.sectionName }))]} />
      <Filter label={higherEd ? "Course" : "Subject"} value={subjectId ? String(subjectId) : ""} changed={!!subjectId} onChange={(v) => go({ subject: v })} options={[all, ...subjects.map((s) => ({ value: String(s.id), label: s.name }))]} />
      <Filter label="Exam" value={examName ?? ""} changed={!!examName} disabled={!exams.length} onChange={(v) => go({ exam: v })} options={[all, ...exams.map((n) => ({ value: n, label: n }))]} />
      <Filter label="Student" value="" disabled={!students.length} onChange={(v) => go({ studentId: v })} options={[{ value: "", label: "Choose" }, ...students.map((s) => ({ value: String(s.id), label: s.name }))]} />
    </FilterBar>
  );
}
