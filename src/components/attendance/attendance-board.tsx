"use client";
// The class teacher's register for one day. First-visit test: everyone starts present,
// one tap per absent student, one Save, a clear "saved" line, and Undo for any slip.
// Read-only (subject teachers) shows the saved day as words with a dot.
import { useState, useTransition } from "react";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import Link from "@/components/ui/hover-link";
import { Icon } from "@/components/console/icons";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { saveDailyAttendance, type AttStatus } from "@/app/dashboard/attendance/actions";
import { Card, Clear, Face, Track, fmtPct } from "@/components/attendance/parts";

type Row = { id: number; name: string; roll: number | null; photo?: string | null };
type Snap = { marks: Record<number, AttStatus>; holiday: boolean };

// Data palette (sequential ink): the absent ones are darkest, so they are what the eye finds; no alarm colours.
const C = { present: "#d3d6dc", leave: "#a3a3ab", absent: "#17171a" };
const READ_CLASS: Record<AttStatus, string> = { present: "ct-ok", absent: "text-[var(--ct-text)]", late: "ct-warn", leave: "text-[var(--ct-muted)]", holiday: "text-[var(--ct-muted)]" };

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
  // Whole-day holiday toggle: when on, per-student marks can't be set and the
  // whole section is saved as "holiday" (excluded from attendance %).
  // Already saved as a holiday, or not marked yet and the calendar says holiday.
  const [holiday, setHoliday] = useState(() => roster.length > 0 &&
    (roster.every((r) => initial[r.id] === "holiday") || (!!holidayName && roster.every((r) => !initial[r.id]))));
  // Undo: every change keeps the state before it.
  const [history, setHistory] = useState<Snap[]>([]);

  const change = (next: Snap) => {
    setHistory((h) => [...h.slice(-49), { marks, holiday }]);
    setMarks(next.marks); setHoliday(next.holiday); setDirty(true); setSaved(false); setErr(null);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setMarks(prev.marks); setHoliday(prev.holiday); setDirty(true); setSaved(false); setErr(null);
  };
  // "Mark all" never overrides a student who is on approved leave.
  const setAll = (status: AttStatus) => change({ marks: Object.fromEntries(roster.map((r) => [r.id, leave.has(r.id) ? "leave" : status])), holiday });
  const setOne = (id: number, status: AttStatus) => change({ marks: { ...marks, [id]: status }, holiday });
  const toggle = (id: number) => setOne(id, marks[id] === "absent" ? (leave.has(id) ? "leave" : "present") : "absent");

  // nothing saved for this day yet: everyone shows present, so say plainly that it isn't saved
  const unmarked = roster.length > 0 && roster.every((r) => !initial[r.id]);
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10));
  const sunday = new Date(date + "T00:00:00Z").getUTCDay() === 0;
  const shown = readOnly ? (initial as Record<number, AttStatus | undefined>) : marks;
  const counts = { present: 0, absent: 0, leave: 0 };
  for (const r of roster) { const m = shown[r.id]; if (!m || m === "holiday") continue; if (m === "absent") counts.absent++; else if (m === "leave") counts.leave++; else counts.present++; }
  const counted = counts.present + counts.absent + counts.leave;
  const below = roster
    .map((r) => ({ r, s: summary[r.id] }))
    .filter((x) => x.s && x.s.total > 0 && x.s.pct < 75)
    .sort((a, b) => a.s!.pct - b.s!.pct);
  const anySummary = Object.values(summary).some((s) => s.total > 0);
  const dayLabel = fmtDate(locale, date, { day: "numeric", month: "short" });

  function save() {
    setSaved(false);
    setErr(null);
    start(async () => {
      const res = await saveDailyAttendance({
        sectionId, yearId, date,
        entries: roster.map((r) => ({ studentId: r.id, status: holiday ? "holiday" : marks[r.id] })),
        reason: askReason ? reason : undefined,
      });
      if (res.ok) { setSaved(true); setDirty(false); setAskReason(false); setReason(""); }
      else { setErr(res.error ?? "Not saved"); if ("needReason" in res && res.needReason) setAskReason(true); }
    });
  }

  const savedDayHoliday = readOnly && roster.length > 0 && roster.every((r) => initial[r.id] === "holiday");
  const nothingSaved = readOnly && roster.every((r) => !initial[r.id]);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <UnsavedGuard dirty={dirty && !readOnly} what="attendance marks" />
      <section className="ct-card flex flex-col lg:col-span-8">
        <div className="p-5 pb-4">
          <div className="ct-card-head">
            <Icon name="attendance" size={16} className="ct-ico" />
            <h2>{readOnly ? t("attendance.title") : t("attendance.markToday")}</h2>
            {!readOnly && roster.length > 0 && (
              <span className="ml-auto flex flex-wrap items-center gap-1">
                <button type="button" className="ct-btn ct-btn-quiet h-8! px-2.5! disabled:opacity-40" disabled={holiday} onClick={() => setAll("present")}>All present</button>
                <button type="button" className="ct-btn ct-btn-quiet h-8! px-2.5! disabled:opacity-40" disabled={holiday} onClick={() => setAll("absent")}>All absent</button>
                <button type="button" aria-pressed={holiday} onClick={() => change({ marks, holiday: !holiday })}
                  className={`ct-btn h-8! px-2.5! ${holiday ? "ct-btn-primary" : "ct-btn-quiet"}`}>{t("attendance.holiday")}</button>
              </span>
            )}
          </div>

          {/* the day at a glance: one figure, one split bar */}
          {roster.length > 0 && (
            <div className="mt-4">
              {holiday || savedDayHoliday ? (
                <div className="flex items-baseline gap-2">
                  <span className="ct-fig text-[24px]">{t("attendance.holiday")}</span>
                  <span className="ct-meta">for everyone</span>
                </div>
              ) : nothingSaved ? (
                <div className="flex items-baseline gap-2">
                  <span className="ct-fig is-zero text-[24px]">Not marked</span>
                  <span className="ct-meta">{dayLabel}</span>
                </div>
              ) : (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="ct-fig text-[24px]">{counts.present}</span>
                    <span className="ct-meta">of {roster.length} present</span>
                  </div>
                  <div className="ct-split mt-3" role="img" aria-label={`${counts.present} present, ${counts.absent} absent, ${counts.leave} on leave`}>
                    {counted > 0 && (["absent", "leave", "present"] as const).map((k, i) => counts[k] > 0 && (
                      <i key={k} style={{ width: `${(counts[k] / counted) * 100}%`, background: C[k], animationDelay: `${i * 60}ms` }} />
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1" aria-live="polite">
                    <span className="ct-meta inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: C.present }} />{t("attendance.present")} {counts.present}</span>
                    <span className="ct-meta inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: C.absent }} />{t("attendance.absent")} {counts.absent}</span>
                    {counts.leave > 0 && <span className="ct-meta inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: C.leave }} />{t("attendance.leave")} {counts.leave}</span>}
                  </div>
                </>
              )}
            </div>
          )}

          {/* one plain line, only when it helps */}
          <div className="mt-3 flex flex-col gap-1 text-[13px] text-[var(--ct-text-2)]">
            {!readOnly && date !== today && (
              <p>Showing {fmtDate(locale, date)}, not today. <Link href={`/dashboard/attendance?year=${yearId}&section=${sectionId}`} className="ct-link font-medium">Go to today</Link></p>
            )}
            {!readOnly && unmarked && !holiday && (
              <p>{sunday ? "Sunday. Mark it as a holiday or pick another date." : "Everyone starts present. Tap who is absent, then save."}</p>
            )}
            {holidayName && <p>{t("attendance.calendarHoliday", { name: holidayName })}</p>}
          </div>
        </div>

        {roster.length === 0 ? (
          <div className="border-t border-[var(--ct-line)] py-10 text-center">
            <div className="text-[15px] font-semibold">No students in this section yet</div>
            <div className="ct-meta mt-1">The office adds students on the Students page.</div>
          </div>
        ) : (
          <ul className="border-t border-[var(--ct-line)]">
            {roster.map((r) => {
              const m = marks[r.id];
              const absent = !readOnly && !holiday && m === "absent";
              const tappable = !readOnly && !holiday;
              return (
                <li key={r.id}
                  onClick={tappable ? () => toggle(r.id) : undefined}
                  className={`flex items-center gap-3 border-b border-[var(--ct-line)] px-5 py-2 transition-colors duration-[120ms] last:border-b-0 ${tappable ? "cursor-pointer select-none hover:bg-[var(--ct-sunk)]" : ""} ${absent ? "bg-[var(--ct-paper)] hover:bg-[var(--ct-paper)]" : ""}`}>
                  <span className="ct-code w-7 shrink-0 text-right">{r.roll ?? "–"}</span>
                  <Face name={r.name} photo={r.photo} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{r.name}</span>
                    {leave.has(r.id) && <span className="ct-meta block">{t("attendance.onApprovedLeave")}</span>}
                  </span>
                  {readOnly ? (
                    initial[r.id]
                      ? <span className={`ct-status ${READ_CLASS[initial[r.id]]}`}>{t(`attendance.${initial[r.id]}`)}</span>
                      : <span className="text-[var(--ct-faint)]">—</span>
                  ) : (
                    <span role="group" aria-label={r.name} onClick={(e) => e.stopPropagation()}
                      className={`inline-flex shrink-0 rounded-[8px] border border-[var(--ct-line-strong)] bg-white p-0.5 ${holiday ? "opacity-40" : ""}`}>
                      {(["present", "absent"] as const).map((k) => {
                        const on = !holiday && m === k;
                        return (
                          <button key={k} type="button" disabled={holiday} onClick={() => setOne(r.id, k)}
                            aria-pressed={on} aria-label={`${r.name}: ${k}`}
                            className={`h-8 min-w-[72px] rounded-[6px] px-3 text-[13px] transition-colors duration-[120ms] ${
                              on ? (k === "absent" ? "bg-[var(--ct-ink)] font-semibold text-white" : "bg-[var(--ct-ok-soft)] font-semibold text-[var(--ct-ok)]")
                                : "text-[var(--ct-muted)] hover:bg-[var(--ct-paper)] hover:text-[var(--ct-text)]"} ${holiday ? "cursor-not-allowed" : ""}`}>
                            {t(`attendance.${k}`)}
                          </button>
                        );
                      })}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {!readOnly && roster.length > 0 && (
          <div className="sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-3 rounded-b-[12px] border-t border-[var(--ct-line)] bg-white px-5 py-3">
            <span className="min-w-0 flex-1 text-[13px]" aria-live="polite">
              {saved ? (
                <span role="status" className="inline-flex items-center gap-2 font-medium text-[var(--ct-ok)]">
                  <Icon name="check" size={16} />{t("attendance.savedFor", { date: fmtDate(locale, date) })}
                </span>
              ) : err ? (
                <span role="alert" className="font-medium text-[var(--ct-bad)]">{err}</span>
              ) : dirty ? (
                <span className="ct-needs">Not saved yet</span>
              ) : unmarked && !holiday ? (
                <span className="ct-meta">Not saved yet</span>
              ) : (
                <span className="ct-meta">Saved for {dayLabel}</span>
              )}
            </span>
            {askReason && (
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus
                aria-label="Reason for changing a saved day" placeholder="Reason for the change"
                className="ct-input min-w-[220px] flex-1" />
            )}
            <button type="button" onClick={undo} disabled={!history.length || pending}
              className="ct-btn ct-btn-quiet disabled:opacity-40">Undo</button>
            <button type="button" onClick={save} disabled={pending || (askReason && reason.trim().length < 3)}
              className="ct-btn ct-btn-primary disabled:opacity-60">
              <Icon name="check" size={16} />
              {pending ? t("common.saving") : t("attendance.saveAttendance")}
            </button>
          </div>
        )}
      </section>

      {/* students under 75% this year */}
      <Card icon="alert" title="Below 75%" className="self-start lg:col-span-4">
        {below.length ? (
          <>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="ct-fig text-[24px]">{below.length}</span>
              <span className="ct-meta">of {roster.length} students</span>
            </div>
            <ul className="mt-3">
              {below.map(({ r, s }) => (
                <li key={r.id} className="flex items-center gap-3 border-b border-[var(--ct-line)] py-2 last:border-b-0">
                  <span className="min-w-0 flex-1 truncate text-[14px]">{r.name}</span>
                  <Track pct={s!.pct} className="w-16" />
                  <span className="w-12 text-right text-[13px] font-semibold tabular-nums">{fmtPct(s!.pct)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : anySummary ? (
          <Clear title="Everyone at 75% or more" line="This year so far" />
        ) : (
          <div className="ct-meta mt-4">Shows here once attendance is saved.</div>
        )}
      </Card>
    </div>
  );
}
