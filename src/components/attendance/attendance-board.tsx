"use client";
// The class teacher's register for one day: title row with the day's actions, a summary strip, the class as
// tiles (everyone starts present, one tap flips a student to absent), Undo, a sticky save bar with the status,
// and the students below 75% on the right. Read-only (subject teachers) shows the saved day on the same tiles.
import { useEffect, useRef, useState, useTransition } from "react";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { saveDailyAttendance, type AttStatus } from "@/app/dashboard/attendance/actions";
import { useTwinInsights, TwinHead, TwinBody } from "./twin-insight";
import { Btn, BtnRow, Card, Chip, Clear, Empty, Face, Info, Input, Metric, PageHead, Ring, RowBlock, Kv, Speedometer, fmtPct } from "@/ui/parts";

type Row = { id: number; name: string; roll: number | string | null; photo?: string | null };
type Snap = { marks: Record<number, AttStatus>; holiday: boolean };

export function AttendanceBoard({
  sectionId, yearId, date, roster, initial, summary, onLeave = [], holidayName = null, readOnly = false, extra, filters, minimum = 75, insight,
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
  insight?: { daily: { on_date: string; present: number; total: number }[]; streak: Record<number, number> }; // Twin insight inputs
  extra?: React.ReactNode;     // shown under the summary (the corrections inbox)
  filters?: React.ReactNode;   // the filter bar, drawn under the title (Semrush order: breadcrumb, title, filters)
  minimum?: number;            // the institution's minimum attendance % (Settings > Attendance rules)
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
  // a Sunday is saved only after the teacher says it was a working day (tester issue 15)
  const [askSunday, setAskSunday] = useState(false);
  const [sundayOk, setSundayOk] = useState(false);
  // Whole-day holiday toggle: when on, per-student marks can't be set and the
  // whole section is saved as "holiday" (excluded from attendance %).
  // Already saved as a holiday, or not marked yet and the calendar says holiday.
  const [holiday, setHoliday] = useState(() => roster.length > 0 &&
    (roster.every((r) => initial[r.id] === "holiday") || (!!holidayName && roster.every((r) => !initial[r.id]))));
  // Undo: every change keeps the state before it.
  const [history, setHistory] = useState<Snap[]>([]);
  // One dark Save per view: the save bar shows its own Save only while the title row's Save is out of sight.
  const headSave = useRef<HTMLDivElement>(null);
  const [headSeen, setHeadSeen] = useState(true);
  useEffect(() => {
    const el = headSave.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setHeadSeen(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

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
  // One tap: present <-> absent. A student on approved leave goes leave -> present (came after all) -> absent -> leave.
  const setTo = (id: number, status: AttStatus) => { if (marks[id] !== status) change({ marks: { ...marks, [id]: status }, holiday }); };

  // nothing saved for this day yet: everyone shows present, so the save bar says plainly that it isn't saved
  const unmarked = roster.length > 0 && roster.every((r) => !initial[r.id]);
  const sunday = new Date(date + "T00:00:00Z").getUTCDay() === 0;
  const shown = readOnly ? (initial as Record<number, AttStatus | undefined>) : marks;
  const counts = { present: 0, absent: 0, leave: 0 };
  for (const r of roster) { const m = shown[r.id]; if (!m || m === "holiday") continue; if (m === "absent") counts.absent++; else if (m === "leave") counts.leave++; else counts.present++; }
  const counted = counts.present + counts.absent + counts.leave;
  const below = roster
    .map((r) => ({ r, s: summary[r.id] }))
    .filter((x) => x.s && x.s.total > 0 && x.s.pct < minimum)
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
        confirmDayOff: sundayOk,
      });
      if (res.ok) { setSaved(true); setDirty(false); setAskReason(false); setReason(""); }
      else {
        setErr(res.error ?? "Not saved");
        if ("needReason" in res && res.needReason) setAskReason(true);
        if ("needConfirm" in res && res.needConfirm) setAskSunday(true);
      }
    });
  }

  const savedDayHoliday = readOnly && roster.length > 0 && roster.every((r) => initial[r.id] === "holiday");
  const nothingSaved = readOnly && roster.every((r) => !initial[r.id]);
  const dayOff = holiday || savedDayHoliday;
  const marking = !readOnly && roster.length > 0;
  const tappable = marking && !holiday;
  // long roll numbers (colleges: 25SCS1003001150) go under the name; short school rolls stay in the left column
  const longRoll = roster.some((x) => String(x.roll ?? "").length > 4);
  // Twin insight: worked out from the register; its head sits in the Summary title row, the text below it
  const twin = useTwinInsights({ roster, marks: shown, summary, minimum, date,
    todayPct: !nothingSaved && counted > 0 ? (counts.present / counted) * 100 : null, daily: insight?.daily ?? [], streak: insight?.streak ?? {} });
  const [twinStep, setTwinAt] = useState(0);
  const twinAt = Math.min(twinStep, Math.max(0, twin.length - 1));
  const twinOn = !dayOff && !!insight && twin.length > 0;
  const saveBtn = (
    <Btn kind="primary" icon="check" onClick={save} disabled={pending || (askReason && reason.trim().length < 3) || (askSunday && !sundayOk)}>
      {pending ? t("common.saving") : t("attendance.saveAttendance")}
    </Btn>
  );

  return (
    <div>
      <UnsavedGuard dirty={dirty && !readOnly} what="attendance marks" />
      <PageHead title={t("attendance.title")}
        sub={(readOnly || holidayName || (sunday && !dayOff)) ? <span className="inline-flex flex-wrap items-center gap-2">
          {/* the date is in the Date filter; only notes that matter show here */}
          {readOnly && <Chip>View only</Chip>}
          {holidayName && <Chip tone="link">{holidayName}</Chip>}
          {sunday && !dayOff && !holidayName && <Chip>Sunday</Chip>}
        </span> : undefined}>
        {marking && (
          <div ref={headSave}>
            <BtnRow>
              <Btn kind="secondary" disabled={holiday} onClick={() => setAll("absent")}>All absent</Btn>
              <Btn disabled={holiday} onClick={() => setAll("present")}>All present</Btn>
              <Btn aria-pressed={holiday} onClick={() => change({ marks, holiday: !holiday })}
                className={holiday ? "border-[var(--ct-link)] bg-[var(--ct-paper-on)] text-[var(--ct-link)]" : ""}>{t("attendance.holiday")}</Btn>
              {saveBtn}
            </BtnRow>
          </div>
        )}
      </PageHead>
      {filters}

      <div className="flex flex-col gap-5">
      {/* the day at a glance: one hero figure, one split bar, the absent count */}
      {roster.length > 0 && (
        <Card title="Summary" tab right={twinOn ? <div className="hidden w-[400px] lg:block"><TwinHead count={twin.length} at={twinAt} onStep={setTwinAt} /></div> : undefined}>
          {/* the meter on the left, the two figures beside it, all centred on one line */}
          <div className="flex flex-wrap items-center gap-x-12 gap-y-4" aria-live="polite">
            {!dayOff && !nothingSaved && counted > 0 && (
              <Speedometer pct={(counts.present / counted) * 100} minimum={minimum} label={`Present ${dayLabel}`} size={180} />
            )}
            <div className="ct-metrics items-center">
              {/* no "Attendance" label above Holiday / Not marked: the page already says Attendance */}
              {dayOff ? (
                // a playful holiday: a calendar page with the sun coming up over it and a little confetti
                <div className="ct-holiday flex min-w-0 items-center gap-5">
                  <svg width="84" height="84" viewBox="0 0 84 84" aria-hidden className="ct-holiday-art">
                    <circle className="ct-holiday-sun" cx="60" cy="22" r="13" fill="#ff8c43" />
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((d) => (
                      <line key={d} x1="60" y1="2" x2="60" y2="6" stroke="#ff8c43" strokeWidth="3" strokeLinecap="round" transform={`rotate(${d} 60 22)`} />
                    ))}
                    <rect x="10" y="22" width="52" height="52" rx="10" fill="#fff" stroke="#1b1d1c" strokeWidth="2.5" />
                    <path d="M10 32C10 26.5 14.5 22 20 22H52C57.5 22 62 26.5 62 32V36H10Z" fill="var(--ct-crimson)" />
                    <line x1="22" y1="17" x2="22" y2="27" stroke="#1b1d1c" strokeWidth="2.5" strokeLinecap="round" />
                    <line x1="50" y1="17" x2="50" y2="27" stroke="#1b1d1c" strokeWidth="2.5" strokeLinecap="round" />
                    <path d="M26 54L33 61L47 47" fill="none" stroke="var(--ct-present)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="8" cy="12" r="2.5" fill="#2bb3ff" /><circle cx="74" cy="56" r="2.5" fill="var(--ct-present)" />
                    <rect x="70" y="44" width="5" height="5" rx="1" fill="var(--ct-crimson)" transform="rotate(20 72 46)" /><circle cx="4" cy="44" r="2" fill="#ff8c43" />
                  </svg>
                  <div className="min-w-0">
                    <span className="ct-fig block text-[32px]">{t("attendance.holiday")}</span>
                    {holidayName && <div className="mt-1 text-[14px] text-[var(--ct-muted)]">{holidayName}</div>}
                  </div>
                </div>
              )
                : nothingSaved ? <span className="ct-fig text-[32px] text-[var(--ct-muted)]">Not marked</span>
                : <Metric label={t("attendance.present")} value={`${counts.present}/${roster.length}`} zero={!counts.present} size={32} />}
              {!dayOff && !nothingSaved && (
                <div className="min-w-0"><div className="ct-mlabel">{t("attendance.absent")}</div><div className="mt-2"><span className="ct-fig" style={{ fontSize: 32, color: counts.absent ? "var(--ct-absent)" : undefined }}>{counts.absent}</span></div></div>
              )}
            </div>
            {twinOn && (
              <div className="min-w-[280px] flex-1 lg:ml-auto lg:w-[400px] lg:flex-none">
                <div className="mb-2 lg:hidden"><TwinHead count={twin.length} at={twinAt} onStep={setTwinAt} /></div>
                <TwinBody item={twin[twinAt]} />
              </div>
            )}
          </div>
        </Card>
      )}

      {extra}

      <div className="grid gap-5 lg:grid-cols-12">
        <Card flush className="ct-card-bare lg:col-span-7" count={roster.length || undefined}
          title={<span className="inline-flex items-center gap-1.5">{t("common.students")}{marking && <Info text="Everyone starts present. Tap who is absent, then save." />}</span>}>
          {roster.length === 0 ? (
            <Empty icon="students" title="No students yet" line="The office adds them on Students." className="py-10" />
          ) : (
            // one full-width row per student (owner, 4 Dec: no small blocks): roll, photo, name, then Present | Absent
            <div>
              {roster.map((r) => {
                const m = shown[r.id];
                const absent = !dayOff && m === "absent";
                const word = dayOff ? t("attendance.holiday") : m ? t(`attendance.${m}`) : "Not marked";
                return (
                  <div key={r.id} className={`ct-row ${absent ? "is-absent" : ""}`} title={`${r.name}: ${word}`}>
                    {!longRoll && <div className="ct-row-lead">{r.roll ?? "–"}</div>}
                    <Face name={r.name} photo={r.photo} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="ct-row-name truncate">{r.name}</span>
                        {!dayOff && m === "leave" && <Chip>Leave</Chip>}
                        {!dayOff && m === "late" && <Chip>{t("attendance.late")}</Chip>}
                      </div>
                      {longRoll && <div className="mt-0.5 text-[13px]"><Kv k="Roll" v={r.roll ?? "–"} /></div>}
                    </div>
                    {tappable ? (
                      <div className="ct-seg ct-att shrink-0" role="group" aria-label={`${r.name}, ${r.roll ?? ""}`}>
                        <button type="button" aria-pressed={!absent && m !== "leave"} onClick={() => setTo(r.id, "present")}
                          className={!absent && m !== "leave" ? "font-semibold" : ""}>{t("attendance.present")}</button>
                        <button type="button" aria-pressed={absent} onClick={() => setTo(r.id, "absent")}
                          className={absent ? "font-semibold" : ""}>{t("attendance.absent")}</button>
                      </div>
                    ) : (
                      <span className={`shrink-0 text-[14px] ${absent ? "font-semibold text-[var(--ct-bad)]" : "text-[var(--ct-muted)]"}`}>{word}</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {marking && (
            <div className="ct-floatbar" role="region" aria-label="Save attendance">{/* floating save bar (owner, 4 Dec) */}{void headSeen}
              <span className="min-w-0 flex-1" aria-live="polite">
                {saved ? (
                  <span role="status" className="ct-status ct-ok">{t("attendance.savedFor", { date: fmtDate(locale, date) })}</span>
                ) : err ? (
                  <span role="alert" className="text-[12px] font-medium text-[var(--ct-bad)]">{err}</span>
                ) : dirty || (unmarked && !holiday) ? (
                  <span className="text-[14px]">{/* owner, 4 Dec: no "Not saved yet" + dot; the live counts instead */}
                    <Kv k={t("attendance.present")} v={<b className="font-semibold text-[var(--ct-present)]">{counts.present}</b>} />
                    <Kv k={t("attendance.absent")} v={<b className="font-semibold text-[var(--ct-absent)]">{counts.absent}</b>} />
                  </span>
                ) : (
                  <span className="ct-meta">Saved for {dayLabel}</span>
                )}
              </span>
              {askReason && (
                <label className="text-[12px] text-ink-700">Reason for the change<Input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus
                  aria-label="Reason for changing a saved day" className="min-w-[200px] flex-1" /></label>
              )}
              {(askSunday || (sunday && !holiday && !holidayName && dirty)) && (
                <label className="inline-flex items-center gap-1.5 text-[12px] text-ink-700">
                  <input type="checkbox" checked={sundayOk} onChange={(e) => { setSundayOk(e.target.checked); setErr(null); }} />
                  Sunday: it was a working day
                </label>
              )}
              <BtnRow>
                <button type="button" className="ct-undo" onClick={undo} disabled={!history.length || pending}>Undo</button>
                {saveBtn}
              </BtnRow>
            </div>
          )}
        </Card>

        {/* students under the institution's minimum this year, shown in red */}
        <Card title={`Below ${fmtPct(minimum)}`} count={below.length || undefined} flush className="ct-card-bare self-start lg:col-span-5">
          {below.length ? (
            below.map(({ r, s }) => (
              <RowBlock key={r.id} name={r.name} photo={r.photo} code={<Kv k="Roll" v={r.roll ?? "–"} />} className="gap-3"
                aside={<span className="t-absent inline-flex items-center gap-2 whitespace-nowrap" style={{ ["--tone" as string]: "var(--ct-absent)" } as React.CSSProperties}><Ring pct={s!.pct} label={`${fmtPct(s!.pct)} attended, below ${fmtPct(minimum)}`} /><span className="text-[var(--ct-absent)]">{fmtPct(s!.pct)}</span></span>} />
            ))
          ) : (
            <div className="p-5">
              {anySummary ? <Clear title={`All at ${fmtPct(minimum)} or more`} /> : <span className="ct-meta">Shows after the first save</span>}
            </div>
          )}
        </Card>
      </div>
      </div>
    </div>
  );
}
