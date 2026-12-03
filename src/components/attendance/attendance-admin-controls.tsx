"use client";
// Office / principal overview filter: Day or Month as tabs, then the date or month.
import { useSearchParams, usePathname } from "next/navigation";
import { useT } from "@/i18n/provider";
import { useNavigate } from "@/components/nav-progress";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export function AttendanceAdminControls({ period, date, month }: { period: "day" | "month"; date: string; month: string }) {
  const t = useT();
  const navigate = useNavigate();
  const pathname = usePathname();
  const params = useSearchParams();

  function push(patch: Record<string, string>, clear: string[] = []) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    for (const k of clear) next.delete(k);
    navigate(`${pathname}?${next.toString()}`);
  }

  const tab = (p: "day" | "month", label: string) => (
    <button type="button" role="tab" aria-selected={period === p} className="ct-tab"
      onClick={() => push({ period: p }, ["section", p === "day" ? "month" : "date"])}>
      {label}
    </button>
  );

  return (
    <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
      <div role="tablist" aria-label={t("common.filter")} className="ct-tabs min-w-[160px] flex-1">
        {tab("day", t("x.periodDay"))}
        {tab("month", t("x.periodMonth"))}
      </div>
      <div className="flex items-center gap-2">
        {period === "day" ? (
          <>
            <label htmlFor="att-date" className="ct-label">{t("attendance.date")}</label>
            <input id="att-date" className="ct-input" type="date" value={date} onChange={(e) => push({ date: e.target.value }, ["section"])} />
            {date !== todayIST() && <button type="button" className="ct-btn" onClick={() => push({ date: todayIST() }, ["section"])}>Today</button>}
          </>
        ) : (
          <>
            <label htmlFor="att-month" className="ct-label">{t("report.month")}</label>
            <input id="att-month" className="ct-input" type="month" value={month} onChange={(e) => push({ month: e.target.value }, ["section"])} />
          </>
        )}
      </div>
    </div>
  );
}
