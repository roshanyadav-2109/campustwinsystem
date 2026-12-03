"use client";
import { useSearchParams, usePathname } from "next/navigation";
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
    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="flex items-center gap-2">
        <label className="ct-label whitespace-nowrap">{t("common.year")}</label>
        <select className="ct-select" value={yearId} onChange={(e) => update({ year: e.target.value })}>
          {years.map((y) => (<option key={y.id} value={y.id}>{y.name}{y.is_current ? " ★" : ""}</option>))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <label className="ct-label whitespace-nowrap">{t("common.section")}</label>
        <select className="ct-select" value={sectionId} onChange={(e) => update({ section: e.target.value })}>
          {sections.map((s) => (<option key={s.id} value={s.id}>{s.class_name}-{s.name}</option>))}
        </select>
      </div>
      {date !== undefined && (
        <div className="flex items-center gap-2">
          <label className="ct-label whitespace-nowrap">{t("attendance.date")}</label>
          <div className="flex gap-2">
            <input className="ct-input" type="date" value={date} onChange={(e) => update({ date: e.target.value })} />
            {/* back to today in one tap (India time) */}
            {date && date !== todayIST() && (
              <button type="button" onClick={() => update({ date: todayIST() })}
                className="ct-btn">Today</button>
            )}
          </div>
        </div>
      )}
      {extra}
    </div>
  );
}
