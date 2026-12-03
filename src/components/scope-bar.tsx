"use client";
import { useSearchParams, usePathname } from "next/navigation";
import { Select, Input } from "@/components/ui/field";
import { useT } from "@/i18n/provider";
import type { YearOpt, SectionOpt } from "@/lib/data/scope";
import { useNavigate } from "@/components/nav-progress";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// Compact filter bar for attendance/marks: year + section (+ optional date/extra).
export function ScopeBar({
  years, sections, yearId, sectionId, date, extra,
}: {
  years: YearOpt[];
  sections: SectionOpt[];
  yearId: number;
  sectionId: number;
  date?: string;
  extra?: React.ReactNode;
}) {
  const t = useT();
  const navigate = useNavigate();
  const pathname = usePathname();
  const params = useSearchParams();

  function update(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    // A new section has its own roster/history — drop section-specific params.
    if ("section" in patch) { next.delete("date"); next.delete("student"); }
    navigate(`${pathname}?${next.toString()}`);
  }

  return (
    <div className="mb-5 flex flex-wrap items-end gap-3 max-lg:rounded-md max-lg:border max-lg:border-hair max-lg:bg-surface max-lg:p-3 max-lg:shadow-[var(--shadow-card)] lg:mb-3 lg:items-center lg:gap-6">
      <div className="min-w-[130px] flex-1 lg:flex lg:min-w-0 lg:flex-none lg:items-center lg:gap-2">
        <label className="t-label mb-1 block lg:mb-0 lg:whitespace-nowrap">{t("common.year")}</label>
        <Select value={yearId} onChange={(e) => update({ year: e.target.value })}>
          {years.map((y) => (<option key={y.id} value={y.id}>{y.name}{y.is_current ? " ★" : ""}</option>))}
        </Select>
      </div>
      <div className="min-w-[150px] flex-1 lg:flex lg:min-w-0 lg:flex-none lg:items-center lg:gap-2">
        <label className="t-label mb-1 block lg:mb-0 lg:whitespace-nowrap">{t("common.section")}</label>
        <Select value={sectionId} onChange={(e) => update({ section: e.target.value })}>
          {sections.map((s) => (<option key={s.id} value={s.id}>{s.class_name}-{s.name}</option>))}
        </Select>
      </div>
      {date !== undefined && (
        <div className="min-w-[150px] flex-1 lg:flex lg:min-w-0 lg:flex-none lg:items-center lg:gap-2">
          <label className="t-label mb-1 block lg:mb-0 lg:whitespace-nowrap">{t("attendance.date")}</label>
          <div className="flex gap-2">
            <Input type="date" value={date} onChange={(e) => update({ date: e.target.value })} />
            {/* back to today in one tap (India time) */}
            {date && date !== todayIST() && (
              <button type="button" onClick={() => update({ date: todayIST() })}
                className="h-10 shrink-0 rounded-sm border border-hair px-3 text-[13px] font-medium text-[#0F6CBD] hover:bg-panel">Today</button>
            )}
          </div>
        </div>
      )}
      {extra}
    </div>
  );
}
