"use client";
// Teacher register filters: year, section and day as blue words in one bar, Today when another day is open.
import { useSearchParams, usePathname } from "next/navigation";
import { useT } from "@/i18n/provider";
import type { YearOpt, SectionOpt } from "@/lib/data/scope";
import { useNavigate } from "@/components/nav-progress";
import { FilterBar, Filter, FilterDate } from "@/ui/parts";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export function AttendanceFilters({ years, sections, yearId, sectionId, date, right, children }: {
  years: YearOpt[]; sections: SectionOpt[]; yearId: number; sectionId: number; date: string;
  right?: React.ReactNode; children?: React.ReactNode; // more filters, and what acts on the whole table
}) {
  const t = useT();
  const navigate = useNavigate();
  const pathname = usePathname();
  const params = useSearchParams();

  function update(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    // A new section has its own roster and history: drop section-specific params.
    if ("section" in patch) { next.delete("date"); next.delete("student"); }
    navigate(`${pathname}?${next.toString()}`);
  }

  return (
    <FilterBar label={t("common.filter")} right={right}>
      <Filter label={t("common.year")} value={String(yearId)} changed={!years.find((y) => y.id === yearId)?.is_current} onChange={(v) => update({ year: v })}
        options={years.map((y) => ({ value: String(y.id), label: y.name }))} />
      <Filter label={t("common.section")} value={String(sectionId)} onChange={(v) => update({ section: v })}
        options={sections.map((s) => ({ value: String(s.id), label: `${s.class_name}-${s.name}` }))} />
      <FilterDate label={t("attendance.date")} value={date} max={todayIST()} onChange={(v) => update({ date: v })} />
      {children}
    </FilterBar>
  );
}
