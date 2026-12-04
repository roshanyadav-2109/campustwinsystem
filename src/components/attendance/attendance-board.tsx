"use client";
// The class teacher's register for one day: title row with the day's actions, a summary strip, the class as
// tiles (everyone starts present, one tap flips a student to absent), Undo, a sticky save bar with the status,
// and the students below 75% on the right. Read-only (subject teachers) shows the saved day on the same tiles.
import { useEffect, useRef, useState, useTransition } from "react";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { saveDailyAttendance, type AttStatus } from "@/app/dashboard/attendance/actions";
import { Btn, BtnRow, CAT, Card, Chip, Clear, Empty, Face, Info, Input, Metric, PageHead, Ring, RowBlock, RowGrid, Split, fmtPct } from "@/ui/parts";

type Row = { id: number; name: string; roll: number | null; photo?: string | null };
type Snap = { marks: Record<number, AttStatus>; holiday: boolean };

export function AttendanceBoard({
  sectionId, yearId, date, roster, initial, summary, onLeave = [], holidayName = null, readOnly = false, extra,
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
  extra?: React.ReactNode;     // shown under the summary (the corrections inbox)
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
  const toggle = (id: number) => {
    const m = marks[id];
    const next: AttStatus = leave.has(id) ? (m === "leave" ? "present" : m === "absent" ? "leave" : "absent") : m === "absent" ? "present" : "absent";
    change({ marks: { ...marks, [id]: next }, holiday });
  };

  // nothing saved for this day yet: everyone shows present, so the save bar says plainly that it isn't saved
  const unmarked = roster.length > 0 && roster.every((r) => !initial[r.id]);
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
  const dayOff = holiday || savedDayHoliday;
  const marking = !readOnly && roster.length > 0;
  const tappable = marking && !holiday;
  const saveBtn = (
    <Btn kind="primary" icon="check" onClick={save} disabled={pending || (askReason && reason.trim().length < 3)}>
      {pending ? t("common.saving") : t("attendance.saveAttendance")}
    </Btn>
  );

  return (
    <div>
      <UnsavedGuard dirty={dirty && !readOnly} what="attendance marks" />
      <PageHead title={t("attendance.title")}
        sub={<span className="inline-flex flex-wrap items-center gap-2">
          {fmtDate(locale, date, { weekday: "short", day: "numeric", month: "short" })}
          {readOnly && <Chip>View only</Chip>}
          {holidayName && <Chip tone="link">{holidayName}</Chip>}
          {sunday && !dayOff && !holidayName && <Chip>Sunday</Chip>}
        </span>}>
        {marking && (
          <div ref={headSave}>
            <BtnRow>
              <Btn kind="quiet" disabled={holiday} onClick={() => setAll("absent")}>All absent</Btn>
              <Btn disabled={holiday} onClick={() => setAll("present")}>All present</Btn>
              <Btn aria-pressed={holiday} onClick={() => change({ marks, holiday: !holiday })}
                className={holiday ? "border-[var(--ct-link)] bg-[var(--ct-paper-on)] text-[var(--ct-link)]" : ""}>{t("attendance.holiday")}</Btn>
              {saveBtn}
            </BtnRow>
          </div>
        )}
      </PageHead>

      <div className="flex flex-col gap-4">
      {/* the day at a glance: one hero figure, one split bar, the absent count */}
      {roster.length > 0 && (
        <Card title="Summary" meta={dayLabel}>
          <div className="ct-metrics is-even gap-y-4" aria-live="polite">
            {dayOff ? <Metric label={t("attendance.title")} value={t("attendance.holiday")} size={32} note={holidayName ?? undefined} />
              : nothingSaved ? <Metric label={t("attendance.title")} value="Not marked" zero size={32} />
              : <Metric label={t("attendance.present")} value={`${counts.present}/${roster.length}`} zero={!counts.present} size={32} />}
            {!dayOff && !nothingSaved && counted > 0 && (
              <div className="min-w-0 flex-[2]">
                <div className="ct-mlabel">{dayLabel}</div>
                <div className="mt-3">
                  <Split label={dayLabel} parts={[
                    { key: "present", label: t("attendance.present"), value: counts.present, text: String(counts.present), color: CAT[0] },
                    { key: "absent", label: t("attendance.absent"), value: counts.absent, text: String(counts.absent), color: CAT[2] },
                    ...(counts.leave ? [{ key: "leave", label: t("attendance.leave"), value: counts.leave, text: String(counts.leave), color: CAT[3] }] : []),
                  ]} />
                </div>
              </div>
            )}
            {!dayOff && !nothingSaved && (
              <Metric label={t("attendance.absent")} value={String(counts.absent)} zero={!counts.absent} kind={counts.absent ? "bad" : "neutral"} />
            )}
          </div>
        </Card>
      )}

      {extra}

      <div className="grid gap-4 lg:grid-cols-12">
        <Card flush className="lg:col-span-8" count={roster.length || undefined}
          title={<span className="inline-flex items-center gap-1.5">{t("common.students")}{marking && <Info text="Everyone starts present. Tap who is absent, then save." />}</span>}>
          {roster.length === 0 ? (
            <Empty icon="students" title="No students yet" line="The office adds them on Students." className="py-10" />
          ) : (
            <div className="p-5">
              <RowGrid cols={5} className="max-sm:grid-cols-2">
                {roster.map((r) => {
                  const m = shown[r.id];
                  const absent = !dayOff && m === "absent";
                  const first = r.name.split(" ").filter(Boolean)[0] ?? r.name;
                  const word = dayOff ? t("attendance.holiday") : m ? t(`attendance.${m}`) : "Not marked";
                  const body = (
                    <>
                      <Face name={r.name} photo={r.photo} size={40} />
                      <span className="min-w-0 flex-1 text-left">
                        <span className={`ct-row-name block truncate ${absent ? "text-white" : ""}`}>{first}</span>
                        <span className="mt-0.5 flex items-center gap-1.5">
                          <span className={`ct-code ${absent ? "text-white" : ""}`}>{r.roll ?? "–"}</span>
                          {!dayOff && m === "leave" && <Chip>Leave</Chip>}
                          {!dayOff && m === "late" && <Chip>{t("attendance.late")}</Chip>}
                        </span>
                        {!tappable && <span className="sr-only">{word}</span>}
                      </span>
                    </>
                  );
                  const look = `transition-colors duration-[120ms] ${absent ? "bg-[var(--ct-ink)] shadow-none" : ""}`;
                  return tappable ? (
                    <button key={r.id} type="button" onClick={() => toggle(r.id)} aria-pressed={absent} title={r.name}
                      aria-label={`${r.name}, ${r.roll ?? ""}: ${word}`}
                      className={`ct-row w-full cursor-pointer select-none ${look} ${absent ? "hover:bg-[var(--ct-strip-hover)]" : "hover:bg-[var(--ct-sunk)]"}`}>
                      {body}
                    </button>
                  ) : (
                    <div key={r.id} title={`${r.name}: ${word}`}
                      className={`ct-row ${look} ${marking ? "cursor-not-allowed opacity-60" : ""}`}>
                      {body}
                    </div>
                  );
                })}
              </RowGrid>
            </div>
          )}

          {marking && (
            <div className="sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-2 rounded-b-[8px] border-t border-[var(--ct-line)] bg-white px-5 py-3">
              <span className="min-w-0 flex-1" aria-live="polite">
                {saved ? (
                  <span role="status" className="ct-status ct-ok">{t("attendance.savedFor", { date: fmtDate(locale, date) })}</span>
                ) : err ? (
                  <span role="alert" className="text-[12px] font-medium text-[var(--ct-bad)]">{err}</span>
                ) : dirty || (unmarked && !holiday) ? (
                  <span className={dirty ? "ct-needs" : "ct-meta"}>Not saved yet</span>
                ) : (
                  <span className="ct-meta">Saved for {dayLabel}</span>
                )}
              </span>
              {askReason && (
                <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus
                  aria-label="Reason for changing a saved day" placeholder="Reason for the change" className="min-w-[200px] flex-1" />
              )}
              <BtnRow>
                <Btn kind="quiet" onClick={undo} disabled={!history.length || pending}>Undo</Btn>
                {!headSeen && saveBtn}
              </BtnRow>
            </div>
          )}
        </Card>

        {/* students under 75% this year */}
        <Card title="Below 75%" count={below.length || undefined} flush className="self-start lg:col-span-4">
          {below.length ? (
            below.map(({ r, s }) => (
              <RowBlock key={r.id} name={r.name} photo={r.photo} code={r.roll ?? "–"}
                aside={<><Ring pct={s!.pct} label={`${fmtPct(s!.pct)} attended`} /><span className="w-14">{fmtPct(s!.pct)}</span></>} />
            ))
          ) : (
            <div className="p-5">
              {anySummary ? <Clear title="All at 75% or more" /> : <span className="ct-meta">Shows after the first save</span>}
            </div>
          )}
        </Card>
      </div>
      </div>
    </div>
  );
}
