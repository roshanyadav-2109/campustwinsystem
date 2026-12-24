"use client";
// Filters of the homework list: class (the head and the office), section, subject. Kept in the address.
import { usePathname, useSearchParams } from "next/navigation";
import { useNavigate } from "@/components/nav-progress";
import { Filter, FilterBar } from "@/ui/parts";

type Opt = { id: number; label: string };

export function HomeworkFilters({ classes, sections, subjects, classId, sectionId, subjectId, higherEd }: {
  classes?: Opt[]; sections: Opt[]; subjects: Opt[]; classId?: number | null; sectionId: number | null; subjectId: number | null; higherEd: boolean;
}) {
  const navigate = useNavigate(), path = usePathname(), params = useSearchParams();
  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
    next.delete("open");
    // a different class has its own sections; a different section its own subjects
    if ("class" in patch) next.delete("section");
    if ("section" in patch && !classes) next.delete("subject");
    const qs = next.toString();
    navigate(qs ? `${path}?${qs}` : path);
  };
  const one = (label: string, key: string, all: string, list: Opt[], now?: number | null) => (
    <Filter label={label} value={now ? String(now) : ""} changed={!!now} onChange={(v) => go({ [key]: v })} options={[{ value: "", label: all }, ...list.map((o) => ({ value: String(o.id), label: o.label }))]} />
  );
  return (
    <FilterBar label="Homework filters" clear={classId || sectionId || subjectId ? () => go({ class: "", section: "", subject: "" }) : null}>
      {classes && one("Class", "class", "Every class", classes, classId)}
      {one("Section", "section", "Every section", sections, sectionId)}
      {one(higherEd ? "Course" : "Subject", "subject", higherEd ? "Every course" : "Every subject", subjects, subjectId)}
    </FilterBar>
  );
}
