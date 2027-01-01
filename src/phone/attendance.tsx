"use client";
// A student's attendance on a phone (owner, 1 Jan 2027: "attendance opens the detailed page, per subject, per date, school and university different").
// One large figure in the middle, the weeks as a graph, then the same classes two ways: by subject, or by date on a calendar. A college counts classes and
// opens on its subjects; a school counts days and opens on the calendar, with subjects beside it only where a school marks every period.
import { useState } from "react";
import { AttendanceMonth } from "@/components/student/attendance-month";
import type { AttSubject } from "@/components/student/attendance-data";
import { SubjectMark } from "./subject";
import { moodOf } from "./mood";

type Class = { key: string; date: string; what: string; status: string; time: string };
type Month = Pick<React.ComponentProps<typeof AttendanceMonth>, "name" | "word">;

/** One class: its subject, when it was, its sign. Pressed, it opens, and a wrong absence is put right there. */
export function ClassRows({ rows, mark, onOpen, dated }: { rows: (Class & { at?: string })[]; mark: (s: string) => React.ReactNode; onOpen: (key: string) => void; /** inside one subject the date is the name */ dated?: boolean }) {
  return <ul className="ph-att-rows">{rows.map((r) => (
    <li key={r.key}><button type="button" onClick={() => onOpen(r.key)}>{!dated && <SubjectMark name={r.what} size={40} />}<span><b>{dated ? r.at : r.what}</b>{r.time && <small>{r.time}</small>}</span>{mark(r.status)}</button></li>
  ))}</ul>;
}

export function PhoneAttendance({ value, low, minimum, present, held, unit, need, graph, subjects, classes, days, mark, share, lacking, longDay, open, onOpen, month }: {
  value: string; low: boolean; minimum: number; present: number; held: number; unit: string; /** more to attend, to reach the minimum */ need: number; graph: React.ReactNode;
  subjects: AttSubject[]; classes: Class[]; days: { key: string; date: string; status: string }[]; mark: (s: string) => React.ReactNode; share: (x: AttSubject) => string; lacking: (x: AttSubject) => number;
  longDay: (d: string) => string; open: string | null; onOpen: (key: string) => void; month: Month;
}) {
  const whole = days.length > 0;
  const [by, setBy] = useState<"subject" | "date">(whole || !subjects.length ? "date" : "subject");
  const dates = [...new Set(classes.map((c) => c.date))].sort();
  const [date, setDate] = useState(dates.at(-1) ?? null);
  // a day of classes: red when one was missed
  const perDay = dates.map((d) => { const on = classes.filter((c) => c.date === d).map((c) => c.status); return { key: d, date: d, status: on.includes("absent") ? "absent" : on.includes("leave") ? "leave" : "present" }; });
  return (
    <div className="ph-att">
      <div className="ph-att-head" data-mood={moodOf(parseFloat(value), minimum, subjects.filter((x) => x.short).length)}><b data-bad={low ? "" : undefined}>{value}<i>%</i></b><span>{present} of {held} {unit} present</span>{low && need > 0 && <em>Attend {need} more to reach {minimum}%</em>}</div>
      {graph}
      {subjects.length > 0 && (whole || dates.length > 0) && (
        <div className="ph-att-tabs" role="group" aria-label="Show attendance">{(["subject", "date"] as const).map((k) => <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)}>{k === "subject" ? "By subject" : "By date"}</button>)}</div>
      )}
      {by === "subject" ? (
        <ul className="ph-att-rows">{subjects.map((x) => (
          <li key={x.id}><button type="button" aria-expanded={open === `s${x.id}`} onClick={() => onOpen(`s${x.id}`)}><SubjectMark name={x.name} size={40} />
            <span><b>{x.name}</b><small data-bad={x.short ? "" : undefined}>{x.short && lacking(x) > 0 ? `Attend ${lacking(x)} more to reach ${x.minimum}%` : `${x.attended} of ${x.held} classes`}</small>
              <i className="ph-att-bar" aria-hidden><i data-bad={x.short ? "" : undefined} style={{ width: `${Math.min(100, x.pct)}%` }} /></i></span>
            <strong data-bad={x.short ? "" : undefined}>{share(x)}%</strong></button></li>
        ))}</ul>
      ) : whole ? <AttendanceMonth rows={days} signs={[]} open={open} onOpen={onOpen} {...month} /> : dates.length > 0 && (
        <div className="ph-att-dates">
          <AttendanceMonth rows={perDay} signs={[]} open={date} onOpen={setDate} {...month} />
          {date && <section aria-live="polite"><h2 className="t-h2">{longDay(date)}</h2><ClassRows rows={classes.filter((c) => c.date === date)} mark={mark} onOpen={onOpen} /></section>}
        </div>
      )}
    </div>
  );
}
