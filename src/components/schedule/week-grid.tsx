"use client";
// A teacher's week, a class's week, or any teacher's week for the office: days across, times down. A lesson opens its details at the
// side; free periods stay empty. Phones show one day at a time. The student's week is student-week.tsx.
import { roomName } from "@/lib/room-name";
import { useState } from "react";
import { DAYS, cellKey, fmtRange, fmtTime, subjectTones, type GridCells, type Period } from "@/components/schedule/shared";
import { Empty } from "@/ui/parts";
import { CellTeachers } from "./cell-teachers";
import { SubjectMark } from "@/phone/subject";
import { SidePanel } from "@/ui/kit";
import { FactBlocks, Facts } from "@/components/student/record-list";

export const weekDays = (periods: Period[], cells: GridCells) => DAYS.filter((d) => d.n <= 5 || periods.some((p) => cells[cellKey(d.n, p.period_no)]));

/** The head of a week's table: the days, today marked. */
export function DayHeads({ days, today }: { days: readonly { n: number; long: string }[]; today?: number }) {
  return (
    <thead><tr>
      <th scope="col" className="w-[132px] text-left">Time</th>
      {days.map((d) => <th key={d.n} scope="col" aria-current={d.n === today ? "date" : undefined} className="text-left">{d.n === today ? <span className="-ml-2.5 inline-block rounded-[14px] bg-[#0f62fe] px-2.5 py-1 text-white">{d.long}<span className="sr-only">, today</span></span> : d.long}</th>)}
    </tr></thead>
  );
}
export const TimeHead = ({ p }: { p: Period }) => <th scope="row" className="align-middle"><span className="block">{fmtTime(p.start_time)}</span><span className="block text-[12px] font-normal">{p.label}</span></th>;

export function WeekGrid({ periods, cells, today, label, own, none }: {
  periods: Period[]; cells: GridCells;
  today: number; // 1 = Mon .. 7 = Sun
  /** whose week it is */ label: string;
  /** a teacher's week: the class stands first and the subject under it; else the subject first and the teacher under it */ own: boolean;
  /** the words when there is no lesson at all */ none: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [day, setDay] = useState(today >= 1 && today <= 6 ? today : 1);
  if (!Object.keys(cells).length) return <Empty icon="calendar" title={none} />;
  const teaching = periods.filter((p) => !p.is_break), days = weekDays(periods, cells);
  const on = (d: number) => teaching.filter((p) => cells[cellKey(d, p.period_no)]);
  const now = on(today), week = days.reduce((n, d) => n + on(d.n).length, 0);
  const count = (n: number) => `${n} ${n === 1 ? "period" : "periods"}`;
  const workday = days.some((d) => d.n === today);
  const free = teaching.filter((p) => !cells[cellKey(today, p.period_no)]);
  const tone = subjectTones(cells);
  const [od, op] = (open ?? "").split("-").map(Number);
  const cell = open ? cells[open] : undefined, period = periods.find((p) => p.period_no === op);
  return (
    <div>
      <div className="max-lg:hidden"><FactBlocks facts={[[own ? "Teacher" : "Class", label], ["Today", workday ? now.length ? count(now.length) : "None" : "No classes"], ["Free today", workday && now.length ? free.map((p) => p.label).join(", ") || "None" : null], ["This week", count(week)]]} /></div>
      <div className="hidden overflow-x-auto lg:block">
        <table className="kc-plain kc-tt w-full table-fixed" aria-label={`Timetable, ${label}`}>
          <DayHeads days={days} today={today} />
          <tbody>{periods.map((p) => (
            <tr key={p.period_no}>
              <TimeHead p={p} />
              {p.is_break ? <td colSpan={days.length} className="text-center">{p.label}</td> : days.map((d) => {
                const k = cellKey(d.n, p.period_no), c = cells[k];
                return (
                  <td key={d.n} className="p-0! align-top">
                    {c && (
                      <button type="button" aria-expanded={open === k} onClick={() => setOpen(k)} aria-label={`${c.title}${c.sub ? `, ${c.sub}` : ""}, ${d.long}, ${fmtTime(p.start_time)}`}
                        className="kc-tt-c" data-tone={tone(c.title)}>
                        <span className="line-clamp-2 font-semibold" title={c.title}>{c.title}</span>
                        {c.sub && <span className="block truncate text-[13px]" title={c.sub}>{c.sub}</span>}
                        {c.room && <span className="block truncate text-[13px]">{roomName(c.room)}</span>}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div className="lg:hidden">
        <div className="ct-seg ph-days mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Day">
          {days.map((d) => <button key={d.n} type="button" aria-pressed={d.n === day} onClick={() => setDay(d.n)}>{d.short}</button>)}
        </div>
        <ul className="ph-list">
          {teaching.map((p) => {
            const k = cellKey(day, p.period_no), c = cells[k];
            if (!c) return <li key={p.period_no}><div className="ph-in"><span className="ph-who"><i aria-hidden className="ph-subject" style={{ width: 42, height: 42 }} /><span><small>Free</small></span></span><time className="ph-at">{fmtTime(p.start_time)}</time></div></li>;
            return (
              <li key={p.period_no}>
                <button type="button" onClick={() => setOpen(k)} className="ph-in">
                  <span className="ph-who"><SubjectMark name={(own && c.sub) || c.title} /><span><b>{c.title}</b>{!own && c.staff?.length ? <span className="ph-by"><CellTeachers list={c.staff} size={22} /></span> : c.sub && <small>{c.sub}</small>}</span></span>
                  <span className="ph-when"><time className="ph-at">{fmtTime(p.start_time)}</time>{c.room && <small>{roomName(c.room)}</small>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <SidePanel open={!!cell} onClose={() => setOpen(null)} title={cell?.title ?? ""}>
        <Facts facts={[["Day", DAYS.find((d) => d.n === od)?.long], ["Time", period && fmtRange(period.start_time, period.end_time)], ["Period", period?.label], [own ? "Subject" : "Teacher", !own && cell?.staff?.length ? <CellTeachers key="t" list={cell.staff} /> : cell?.sub], ["Room", cell?.room]]} />
      </SidePanel>
    </div>
  );
}
