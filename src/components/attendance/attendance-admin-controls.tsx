"use client";
// Office / principal overview filter bar: Day or Month, then the date or month; Today when another day is open.
import { useSearchParams, usePathname } from "next/navigation";
import { useT } from "@/i18n/provider";
import { useNavigate } from "@/components/nav-progress";
import { Btn, Filter, FilterBar, FilterDate } from "@/ui/parts";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export function AttendanceAdminControls({ period, date, month, keepSection }: { period: "day" | "month"; date: string; month: string; /** stay in the open section when the day changes */ keepSection?: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const pathname = usePathname();
  const params = useSearchParams();
  const drop = keepSection ? [] : ["section"];

  function push(patch: Record<string, string>, clear: string[] = []) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    for (const k of clear) next.delete(k);
    navigate(`${pathname}?${next.toString()}`);
  }

  return (
    <FilterBar label={t("common.filter")}
      right={period === "day" && date !== todayIST() ? <Btn size={28} kind="quiet" onClick={() => push({ date: todayIST() }, drop)}>Today</Btn> : undefined}>
      <Filter label={t("common.filter")} value={period}
        options={[{ value: "day", label: t("x.periodDay") }, { value: "month", label: t("x.periodMonth") }]}
        onChange={(v) => { const p = v === "month" ? "month" : "day"; push({ period: p }, [...drop, p === "day" ? "month" : "date"]); }} />
      {period === "day"
        ? <FilterDate label={t("attendance.date")} value={date} onChange={(v) => push({ date: v }, drop)} />
        : <FilterDate type="month" label={t("report.month")} value={month} onChange={(v) => push({ month: v }, drop)} />}
    </FilterBar>
  );
}
