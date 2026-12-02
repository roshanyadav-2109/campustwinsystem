"use client";
import { TrendArrow } from "@/components/ui/status";
import { useEffect, useState, useTransition } from "react";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusPill, type Status } from "@/components/ui/status";
import { CheckIcon } from "@/components/icons";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { cn } from "@/lib/utils";
import { saveDailyAttendance, type AttStatus } from "@/app/dashboard/attendance/actions";

type Row = { id: number; name: string; roll: number | null };
const STATUSES: { key: AttStatus; short: string; cls: string }[] = [
  { key: "present", short: "P", cls: "bg-up text-white" },
  { key: "absent", short: "A", cls: "bg-down text-white" },
];

const statusStyle: Record<AttStatus, Status> = { present: "up", absent: "down", late: "watch", leave: "flat", holiday: "flat" };

export function AttendanceBoard({
  sectionId, yearId, date, roster, initial, summary, onLeave = [], holidayName = null, readOnly = false,
}: {
  sectionId: number;
  yearId: number;
  date: string;
  roster: Row[];
  initial: Record<number, AttStatus>;
  summary: Record<number, { pct: number; present: number; total: number }>;
  onLeave?: number[];          // students whose approved leave covers this date
  holidayName?: string | null; // a calendar holiday on this date, if any
  readOnly?: boolean;
}) {
  const { t, locale } = useI18n();
  const leave = new Set(onLeave);
  const [marks, setMarks] = useState<Record<number, AttStatus>>(() => {
    const seed: Record<number, AttStatus> = {};
    for (const r of roster) seed[r.id] = initial[r.id] ?? (leave.has(r.id) ? "leave" : "present");
    return seed;
  });
  const [pending, start] = useTransition();
  // changes since the last save (so the teacher knows, and the browser warns before leaving)
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [askReason, setAskReason] = useState(false);
  const [reason, setReason] = useState("");
  // Whole-day holiday toggle: when on, per-student P/A can't be set and the
  // whole section is saved as "holiday" (excluded from attendance %).
  // Already saved as a holiday, or not marked yet and the calendar says holiday.
  const [holiday, setHoliday] = useState(() => roster.length > 0 &&
    (roster.every((r) => initial[r.id] === "holiday") || (!!holidayName && roster.every((r) => !initial[r.id]))));

  // "Mark all" never overrides a student who is on approved leave.
  const setAll = (status: AttStatus) => { setMarks(Object.fromEntries(roster.map((r) => [r.id, leave.has(r.id) ? "leave" : status]))); setDirty(true); };
  const setOne = (id: number, status: AttStatus) => { setMarks((m) => ({ ...m, [id]: status })); setDirty(true); };
  // nothing saved for this day yet: everyone shows present, so say plainly that it isn't saved
  const unmarked = roster.length > 0 && roster.every((r) => !initial[r.id]);
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10));
  const sunday = new Date(date + "T00:00:00Z").getUTCDay() === 0;
  const counts = { present: 0, absent: 0, leave: 0 };
  for (const r of roster) { const m = marks[r.id]; if (m === "absent") counts.absent++; else if (m === "leave") counts.leave++; else counts.present++; }
  useEffect(() => {
    if (readOnly || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, readOnly]);
  const below = roster
    .map((r) => ({ r, s: summary[r.id] }))
    .filter((x) => x.s && x.s.total > 0 && x.s.pct < 75);

  function save() {
    setSaved(false);
    setErr(null);
    start(async () => {
      const res = await saveDailyAttendance({
        sectionId, yearId, date,
        entries: roster.map((r) => ({ studentId: r.id, status: holiday ? "holiday" : marks[r.id] })),
        reason: askReason ? reason : undefined,
      });
      if (res.ok) { setSaved(true); setDirty(false); setAskReason(false); setReason(""); setTimeout(() => setSaved(false), 2500); }
      else { setErr(res.error ?? "Not saved"); if ("needReason" in res && res.needReason) setAskReason(true); }
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader eyebrow={fmtDate(locale, date, { weekday: "long", day: "numeric", month: "long" })} title={readOnly ? t("attendance.title") : t("attendance.markToday")}
          action={readOnly ? undefined : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="subtle" disabled={holiday} onClick={() => setAll("present")}>{t("attendance.markAllPresent")}</Button>
              <Button size="sm" variant="subtle" disabled={holiday} onClick={() => setAll("absent")}>{t("attendance.markAllAbsent")}</Button>
              <button type="button" onClick={() => { setHoliday((v) => !v); setDirty(true); }} aria-pressed={holiday}
                className={cn("h-8 rounded-sm border px-3 text-[13px] font-medium transition-colors",
                  holiday ? "border-[#0F6CBD] bg-[#EBF3FC] text-[#0F6CBD] font-semibold" : "border-hair bg-surface text-ink-700 hover:border-[#B4D6FA] hover:bg-[#F5F9FE]")}>
                {t("attendance.holiday")}
              </button>
            </div>
          )} />
        <CardBody className="pt-2">
          {!readOnly && date !== today && (
            <p className="mb-2 text-[13px] text-ink-700">This is {fmtDate(locale, date)}, not today. <Link href={`/dashboard/attendance?year=${yearId}&section=${sectionId}`} className="font-medium text-[#0F6CBD] hover:underline">Go to today</Link></p>
          )}
          {!readOnly && unmarked && !holiday && (
            <p className="mb-2 rounded-sm border border-hair bg-panel px-3 py-2 text-[13px] text-ink-700">
              {sunday ? "This day is a Sunday and is not marked. Mark it as a holiday, or choose another date. " : "Not marked yet. Everyone starts as present: tap the students who are absent, then save. "}
            </p>
          )}
          {holidayName && (
            <p className="mb-2 rounded-sm border border-hair bg-panel px-3 py-2 text-[13px] text-ink-700">
              {t("attendance.calendarHoliday", { name: holidayName })}
            </p>
          )}
          <ul className="divide-y divide-hair">
            {roster.map((r) => (
              <li key={r.id} className={cn("flex items-center gap-3 py-2", !readOnly && !holiday && marks[r.id] === "absent" && "bg-down/[0.06]")}>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-panel text-[11px] font-semibold text-ink-900 tabular">{r.roll ?? "–"}</span>
                {/* tapping the name switches present and absent (a bigger target than the P / A buttons) */}
                <span className={cn("min-w-0 flex-1 truncate text-[14px] text-ink-900", !readOnly && !holiday && "cursor-pointer select-none py-2")}
                  onClick={readOnly || holiday ? undefined : () => setOne(r.id, marks[r.id] === "absent" ? (leave.has(r.id) ? "leave" : "present") : "absent")}>
                  {r.name}
                  {leave.has(r.id) && <span className="ml-2 text-[12px] text-ink-500">{t("attendance.onApprovedLeave")}</span>}
                </span>
                {readOnly ? (
                  initial[r.id] ? (
                    <StatusPill status={statusStyle[initial[r.id]]}>{t(`attendance.${initial[r.id]}`)}</StatusPill>
                  ) : (
                    <span className="text-[13px] text-ink-900">—</span>
                  )
                ) : (
                  <div className="flex gap-1">
                    {STATUSES.map((s) => (
                      <button key={s.key} disabled={holiday} onClick={() => setOne(r.id, s.key)}
                        aria-pressed={!holiday && marks[r.id] === s.key} aria-label={`${r.name}: ${s.key}`}
                        className={cn("h-10 w-11 rounded-sm sm:h-8 sm:w-9 text-[12px] font-bold transition-colors",
                          holiday ? "cursor-not-allowed bg-panel text-ink-900 opacity-40"
                            : marks[r.id] === s.key ? s.cls : "bg-panel text-ink-900 hover:bg-[#0F6CBD]/[0.05]")}>
                        {s.short}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!readOnly && (
            <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-4 flex flex-wrap items-center gap-3 border-t border-hair bg-surface px-4 py-3 sm:static sm:mx-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:py-0">
              <span className="text-[13px] tabular text-ink-700" aria-live="polite">
                {holiday ? "Holiday for everyone" : `${counts.present} present · ${counts.absent} absent${counts.leave ? ` · ${counts.leave} on leave` : ""}`}
                {dirty && <span className="ml-2 font-medium text-watch">Not saved yet</span>}
              </span>
              {askReason && (
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300}
                  placeholder="Reason for changing a saved day"
                  className="h-9 min-w-[240px] flex-1 rounded-sm border border-hair bg-surface px-3 text-[13px] text-ink-900" />
              )}
              <Button onClick={save} disabled={pending || (askReason && reason.trim().length < 3)}>
                <CheckIcon size={16} />
                {pending ? t("common.saving") : t("attendance.saveAttendance")}
              </Button>
              {saved && <span role="status" className="text-[13px] font-medium text-up">{t("attendance.savedFor", { date: fmtDate(locale, date) })}</span>}
              {err && <span className="text-[13px] font-medium text-down">{err}</span>}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Below-threshold flags */}
      <Card className={below.length ? "border-down/30" : undefined}>
        <CardHeader eyebrow={t("attendance.percent")} title={t("attendance.belowThreshold")} />
        <CardBody className="pt-2">
          {below.length ? (
            <ul className="space-y-1.5">
              {below.map(({ r, s }) => (
                <li key={r.id} className="flex items-center justify-between rounded-sm bg-panel px-2.5 py-1.5">
                  <span className="truncate text-[13px] text-ink-900">{r.name}</span>
                  <span className="inline-flex items-center gap-1 text-[13px] font-semibold tabular text-ink-900"><TrendArrow tone="down" size={12} />{s!.pct}%</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-2 text-[13px] text-ink-900">{t("common.noData")}</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
