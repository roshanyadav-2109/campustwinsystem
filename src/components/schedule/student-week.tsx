"use client";
// A student's (or their parent's) week: one timetable, days across and times down; a class opens its details in the side panel.
// Phones show one day at a time. The office's and teachers' timetable is week-grid.tsx.
import { roomName } from "@/lib/room-name";
import { useState } from "react";
import { downloadPdf } from "@/lib/pdf";
import { timetablePdf } from "@/components/schedule/print";
import { DAYS, cellKey, fmtRange, fmtTime, subjectTones, type GridCells, type Period } from "@/components/schedule/shared";
import { Btn } from "@/ui/parts";
import { SubjectMark } from "@/phone/subject";
import { CellTeachers } from "./cell-teachers";
import { SidePanel } from "@/ui/kit";
import { FactBlocks, Facts, None } from "@/components/student/record-list";

/** Downloads the week as a PDF. */
export function WeekDownload({ periods, cells, title }: { periods: Period[]; cells: GridCells; title: string }) {
  const days = DAYS.map((d) => d.n).filter((d) => d <= 5 || periods.some((p) => cells[cellKey(d, p.period_no)]));
  return (
    <Btn icon="download-simple" onClick={() => void downloadPdf(timetablePdf(title, [], days,
      periods.map((p) => ({ no: p.period_no, label: p.label, isBreak: p.is_break, start: p.start_time })),
      (d, p) => { const c = cells[cellKey(d, p)]; return c ? [c.title, c.sub, c.room].filter(Boolean).join(" / ") : ""; }))}>Download</Btn>
  );
}

export function StudentWeek({ periods, cells, today, section }: { periods: Period[]; cells: GridCells; /** 1 = Monday .. 7 = Sunday */ today: number; section: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [day, setDay] = useState(today >= 1 && today <= 6 ? today : 1);
  if (!Object.keys(cells).length) return <><FactBlocks facts={[["Class", section]]} /><None art="no-students">Your timetable isn&apos;t ready yet</None></>;

  const teaching = periods.filter((p) => !p.is_break);
  const days = DAYS.filter((d) => d.n <= 5 || teaching.some((p) => cells[cellKey(d.n, p.period_no)]));
  const on = (d: number) => teaching.filter((p) => cells[cellKey(d, p.period_no)]);
  const now = on(today);
  const week = days.reduce((n, d) => n + on(d.n).length, 0);
  const count = (n: number) => `${n} ${n === 1 ? "class" : "classes"}`;

  const tone = subjectTones(cells);
  const [od, op] = (open ?? "").split("-").map(Number);
  const cell = open ? cells[open] : undefined, period = periods.find((p) => p.period_no === op);
  return (
    <div>
      <div className="max-lg:hidden"><FactBlocks facts={[["Class", section], ["Today", now.length ? count(now.length) : "No classes"], ["Hours today", now.length ? fmtRange(now[0].start_time, now[now.length - 1].end_time) : null], ["This week", count(week)]]} /></div>

      <div className="hidden overflow-x-auto lg:block">
        <table className="kc-plain kc-tt w-full table-fixed" aria-label={`Timetable, ${section}`}>
          <thead>
            <tr>
              <th scope="col" className="w-[132px] text-left">Time</th>
              {days.map((d) => <th key={d.n} scope="col" aria-current={d.n === today ? "date" : undefined} className="text-left">{d.n === today ? <span className="-ml-2.5 inline-block rounded-[14px] bg-[#0f62fe] px-2.5 py-1 text-white">{d.long}<span className="sr-only">, today</span></span> : d.long}</th>)}
            </tr>
          </thead>
          <tbody>
            {periods.map((p) => (
              <tr key={p.period_no}>
                <th scope="row" className="align-middle"><span className="block">{fmtTime(p.start_time)}</span><span className="block text-[12px] font-normal">{p.label}</span></th>
                {p.is_break ? <td colSpan={days.length} className="text-center">{p.label}</td> : days.map((d) => {
                  const k = cellKey(d.n, p.period_no), c = cells[k];
                  return (
                    <td key={d.n} className="p-0! align-top">
                      {c && (
                        <button type="button" aria-expanded={open === k} onClick={() => setOpen(k)} aria-label={`${c.title}, ${d.long}, ${fmtTime(p.start_time)}${c.room ? `, room ${c.room}` : ""}`}
                          className="kc-tt-c" data-tone={tone(c.title)}>
                          <span className="line-clamp-2 font-semibold" title={c.title}>{c.title}</span>
                          {(c.room || c.sub) && <span className="block truncate text-[12px]">{c.room ? roomName(c.room) : c.sub}</span>}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="lg:hidden">
        <div className="ct-seg ph-days mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Day">
          {days.map((d) => <button key={d.n} type="button" aria-pressed={d.n === day} onClick={() => setDay(d.n)}>{d.short}</button>)}
        </div>
        <ul className="ph-list">
          {on(day).length === 0 && <li><None art="no-students">No classes on {DAYS.find((d) => d.n === day)?.long}.</None></li>}
          {on(day).map((p) => {
            const k = cellKey(day, p.period_no), c = cells[k];
            return (
              <li key={k}>
                <button type="button" onClick={() => setOpen(k)} className="ph-in">
                  <span className="ph-who"><SubjectMark name={c.title} /><span><b>{c.title}</b>{c.staff?.length ? <span className="ph-by"><CellTeachers list={c.staff} size={22} /></span> : c.sub && <small>{c.sub}</small>}</span></span>
                  <span className="ph-when"><time className="ph-at">{fmtTime(p.start_time)}</time>{c.room && <small>{roomName(c.room)}</small>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <SidePanel open={!!cell} onClose={() => setOpen(null)} title={cell?.title ?? ""}>
        <Facts facts={[["Day", DAYS.find((d) => d.n === od)?.long], ["Time", period && fmtRange(period.start_time, period.end_time)], ["Period", period?.label], ["Teacher", cell?.staff?.length ? <CellTeachers key="t" list={cell.staff} /> : cell?.sub], ["Room", cell?.room]]} />
      </SidePanel>
    </div>
  );
}
