"use client";
// The register for one day. Everyone starts present; one press marks a student absent, and the bar with Save stays in view.
// The class teacher marks; a subject teacher sees the saved day on the same table.
import { useRef, useState, useTransition } from "react";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { saveDailyAttendance, type AttStatus } from "@/app/dashboard/attendance/actions";
import type { YearOpt, SectionOpt } from "@/lib/data/scope";
import { AttendanceFilters } from "./attendance-filters";
import { useTwinInsights, TwinHead, TwinBody } from "./twin-insight";
import { TwinOrb } from "@/ui/twin-orb";
import { Btn, Chip, Empty, Face, Filter, Input, PageHead, fmtPct } from "@/ui/parts";
import { MarkCount } from "@/components/teacher/mark-seg";
import { AttendanceMark, Bar, Checkbox, FactsRow, Icon, SidePanel, StateButton } from "@/ui/kit";
import tb from "@/components/teacher/teacher.module.css";

type Row = { id: number; name: string; roll: number | string | null; photo?: string | null; gender?: string | null };
type Snap = { marks: Record<number, AttStatus>; holiday: boolean };

export function AttendanceBoard({
  sectionId, yearId, date, roster, initial, summary, onLeave = [], holidayName = null, readOnly = false, tools, years, sections, minimum = 75, insight,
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
  tools?: React.ReactNode;     // buttons in the title row (corrections asked, mark lectures)
  years: YearOpt[]; sections: SectionOpt[];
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
  const [show, setShow] = useState("all");
  const [twinOpen, setTwinOpen] = useState(false);
  const table = useRef<HTMLTableElement>(null);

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
  const isBelow = (r: Row) => !!summary[r.id] && summary[r.id].total > 0 && summary[r.id].pct < minimum;
  const below = roster.filter(isBelow).sort((a, b) => summary[a.id].pct - summary[b.id].pct);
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
      if (res.ok) { setSaved(true); setDirty(false); setAskReason(false); setReason(""); setAskSunday(false); }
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
  // Twin insight: worked out from the register; shown in the side panel
  const twin = useTwinInsights({ roster, marks: shown, summary, minimum, date,
    todayPct: !nothingSaved && counted > 0 ? (counts.present / counted) * 100 : null, daily: insight?.daily ?? [], streak: insight?.streak ?? {} });
  const [twinStep, setTwinAt] = useState(0);
  const twinAt = Math.min(twinStep, Math.max(0, twin.length - 1));
  const twinOn = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && !dayOff && !!insight && twin.length > 0;
  // P or A marks the student in focus and goes to the next one
  function onKey(e: React.KeyboardEvent<HTMLElement>, id: number) {
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey || (k !== "p" && k !== "a")) return;
    e.preventDefault();
    setTo(id, k === "p" ? "present" : "absent");
    const all = [...(table.current?.querySelectorAll<HTMLElement>("[data-mark]") ?? [])];
    all[all.indexOf(e.currentTarget) + 1]?.querySelector<HTMLElement>("button")?.focus();
  }
  const list = show === "below" ? below : show === "absent" ? roster.filter((r) => shown[r.id] === "absent") : roster;
  const days = (insight?.daily ?? []).filter((d) => d.total > 0).sort((a, b) => a.on_date.localeCompare(b.on_date)).slice(-20);
  const share = days.length ? days.reduce((n, d) => n + d.present, 0) / days.reduce((n, d) => n + d.total, 0) * 100 : null;
  const anySummary = Object.values(summary).some((x) => x.total > 0);
  const shortDay = (d: string) => fmtDate(locale, d, { day: "numeric", month: "short" });
  const bar = marking && (dirty || unmarked || pending || saved || !!err || askReason || askSunday);

  return (
    <div>
      <UnsavedGuard dirty={dirty && !readOnly} what="attendance marks" />
      <PageHead title={t("attendance.title")}
        sub={(readOnly || holidayName || (sunday && !dayOff) || (marking && !unmarked && !dirty)) ? <span className="inline-flex flex-wrap items-center gap-3">
          {readOnly && <Chip>View only</Chip>}
          {marking && !unmarked && !dirty && <Chip tone="ok">Marked</Chip>}
          {holidayName && <Chip>{holidayName}</Chip>}
          {sunday && !dayOff && !holidayName && <Chip>Sunday</Chip>}
        </span> : undefined}>
        {tools}
      </PageHead>

      {roster.length > 0 && !dayOff && (
        // on a phone the names come first: the bar with Save counts them. Computers: small on purpose: the register itself is what the teacher came for
        <FactsRow className={marking ? "max-lg:hidden" : ""} facts={[
          [t("attendance.present"), nothingSaved ? "Not marked" : <>{counts.present}/{roster.length}</>],
          [t("attendance.absent"), nothingSaved ? null : <span className={counts.absent ? "text-[var(--k-alert)]" : ""}>{counts.absent}</span>],
          ["On leave", counts.leave || null],
          [`Last ${days.length} days`, share == null ? null : <span className={share < minimum ? "text-[var(--k-alert)]" : ""}>{Math.round(share)}%</span>],
          [`Below ${fmtPct(minimum)} this year`, anySummary ? <span className={below.length ? "text-[var(--k-alert)]" : ""}>{below.length}</span> : null],
        ]} />
      )}

      <AttendanceFilters years={years} sections={sections} yearId={yearId} sectionId={sectionId} date={date}
        right={<span className="ph-all flex flex-wrap items-center gap-2">
          {twinOn && <Btn size={28} className="max-lg:hidden" aria-expanded={twinOpen} onClick={() => setTwinOpen(true)}><TwinOrb size={18} />Twin insight</Btn>}
          {marking && <>
            <Btn size={28} disabled={holiday} onClick={() => setAll("present")}>All present</Btn>
            <Btn size={28} disabled={holiday} onClick={() => setAll("absent")}>All absent</Btn>
            <Btn size={28} aria-pressed={holiday} onClick={() => change({ marks, holiday: !holiday })} className={holiday ? "bg-[var(--k-on)]" : ""}>{t("attendance.holiday")}</Btn>
          </>}
        </span>}>
        {roster.length > 0 && !dayOff && <Filter label={t("common.students")} value={show} changed={show !== "all"} onChange={setShow}
          options={[{ value: "all", label: "All" }, { value: "absent", label: t("attendance.absent") }, { value: "below", label: `Below ${fmtPct(minimum)}` }]} />}
      </AttendanceFilters>

      {roster.length === 0 ? (
        <Empty art="no-students" icon="students" title="No students yet" line="The office adds them on Students." />
      ) : dayOff ? (
        <Empty art="holiday" title={holidayName ?? t("attendance.holiday")} />
      ) : list.length === 0 ? (
        <Empty art="nobody-absent" title={show === "below" ? `All at ${fmtPct(minimum)} or more` : "Nobody absent"} />
      ) : (
        <table ref={table} data-phone="keep" className={`ph-reg kc-stick w-full text-left ${tb.table}`}>
          <thead>
            <tr>
              <th className="w-px whitespace-nowrap">Roll</th><th>Student</th>
              <th className={tappable ? "lg:w-[300px]" : "text-center lg:w-[180px]"}>{shortDay(date)}</th>
              <th className="max-lg:hidden lg:w-[260px]">This year</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const m = shown[r.id], absent = m === "absent", s = summary[r.id];
              return (
                <tr key={r.id}>
                  <td className="whitespace-nowrap tabular-nums">{r.roll ?? ""}</td>
                  <th scope="row" className="font-normal">
                    <span className="flex min-w-0 items-center gap-3">
                      <Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={30} />
                      <span className="min-w-0">{r.name}</span>
                    </span>
                  </th>
                  <td className={tappable ? "whitespace-nowrap" : "whitespace-nowrap text-center"}>
                    {tappable ? (
                      <span className="flex items-center gap-3">
                        <span className="ct-seg ct-att shrink-0" role="group" data-mark="" aria-label={`${r.name}, ${r.roll ?? ""}`} onKeyDown={(e) => onKey(e, r.id)}>
                          <button type="button" aria-pressed={!absent && m !== "leave"} title={t("attendance.present")} onClick={() => setTo(r.id, "present")}><span className="sr-only">{t("attendance.present")}</span></button>
                          <button type="button" aria-pressed={absent} title={t("attendance.absent")} onClick={() => setTo(r.id, "absent")}><span className="sr-only">{t("attendance.absent")}</span></button>
                        </span>
                        {m === "leave" && <AttendanceMark status="leave" />}
                        {m === "late" && <Chip>{t("attendance.late")}</Chip>}
                      </span>
                    ) : m && m !== "holiday" ? (
                      <span className="inline-flex items-center gap-2"><AttendanceMark status={absent ? "absent" : m === "leave" ? "leave" : "present"} />{m === "late" && t("attendance.late")}</span>
                    ) : "Not marked"}
                  </td>
                  <td className="tabular-nums max-lg:hidden">
                    {s && s.total > 0 ? (
                      <span className="flex items-center gap-3">
                        <Bar width={110} pct={s.pct} mark={minimum} bad={s.pct < minimum} label={`${fmtPct(s.pct)} this year, minimum ${fmtPct(minimum)}`} />
                        <span className={s.pct < minimum ? "font-semibold text-[var(--k-alert)]" : ""}>{fmtPct(s.pct)}</span>
                      </span>
                    ) : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {bar && (
        <div className={`kc-save ${tb.save}`} role="region" aria-label="Save attendance">
          <p aria-live="polite" className={err ? "kc-warn" : undefined}>
            {err ? <><Icon name="warning-circle" size={18} />{err}</>
              : saved && !dirty ? t("attendance.savedFor", { date: fmtDate(locale, date) })
              : holiday ? <>Holiday on {dayLabel}, not saved</>
              : <><MarkCount present={counts.present} absent={counts.absent} />{counts.leave ? <>, <b className="font-semibold">{counts.leave}</b> on leave</> : null}</>}
          </p>
          {askReason && (
            <Input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus placeholder="Reason for the change *"
              aria-label="Reason for changing a saved day" className="w-auto! min-w-[220px] flex-1" />
          )}
          {(askSunday || (sunday && !holiday && !holidayName && dirty)) && (
            <Checkbox label="Working Sunday" checked={sundayOk} onChange={(e) => { setSundayOk(e.target.checked); setErr(null); }} />
          )}
          {history.length > 0 && <Btn kind="quiet" onClick={undo} disabled={pending}>Undo</Btn>}
          <StateButton state={pending ? "working" : saved && !dirty ? "done" : "ready"} ready={t("attendance.saveAttendance")} working={t("common.saving")} done={t("common.saved")}
            onClick={save} disabled={(askReason && reason.trim().length < 3) || (askSunday && !sundayOk)} />
        </div>
      )}

      <SidePanel open={twinOpen && twinOn} onClose={() => setTwinOpen(false)} title="Twin insight">
        <TwinHead count={twin.length} at={twinAt} onStep={setTwinAt} />
        <div className="mt-5"><TwinBody item={twin[twinAt]} /></div>
      </SidePanel>
    </div>
  );
}
