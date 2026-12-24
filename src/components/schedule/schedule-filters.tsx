"use client";
// Whose week to look at: a class or a teacher, one of them chosen.
import { useNavigate } from "@/components/nav-progress";
import type { Named } from "@/components/schedule/shared";
import { Filter, FilterBar } from "@/ui/parts";

export function ScheduleFilters({ mode, sections, teachers, sectionId, teacherId }: { mode: "section" | "teacher"; sections: Named[]; teachers: Named[]; sectionId: number | null; teacherId: number | null }) {
  const go = useNavigate();
  const opts = (list: Named[]) => list.map((s) => ({ value: String(s.id), label: s.name }));
  return (
    <FilterBar label="Whose timetable">
      <Filter label="Show" value={mode} onChange={(v) => go(v === "teacher" ? `/dashboard/schedule?teacher=${teachers[0]?.id ?? ""}` : `/dashboard/schedule?section=${sectionId ?? ""}`)}
        options={[{ value: "section", label: "A class" }, ...(teachers.length ? [{ value: "teacher", label: "A teacher" }] : [])]} />
      {mode === "section"
        ? <Filter label="Class" value={String(sectionId ?? "")} onChange={(v) => go(`/dashboard/schedule?section=${v}`)} options={opts(sections)} />
        : <Filter label="Teacher" value={String(teacherId ?? "")} onChange={(v) => go(`/dashboard/schedule?teacher=${v}`)} options={opts(teachers)} />}
    </FilterBar>
  );
}
