"use client";
// The exam timetable on a phone: the day is said once, over its papers.
import { BlockInside } from "./block";

export type PhonePaper = { id: number; day: string; name: string; cls: string; time: string };
export function PhonePapers({ rows, heading, onOpen }: { rows: PhonePaper[]; heading: (iso: string) => string; onOpen: (id: number) => void }) {
  const days = [...new Set(rows.map((r) => r.day))];
  return (
    <div className="space-y-6 lg:hidden">{days.map((d) => (
      <section key={d}><h2 className="t-h2">{heading(d)}</h2>
        <ul className="ph-list">{rows.filter((r) => r.day === d).map((r) => (
          <li key={r.id}><button type="button" onClick={() => onOpen(r.id)}><BlockInside title={r.name} line={[r.cls, r.time].filter(Boolean).join(", ")} act="Open" chips={[]} /></button></li>
        ))}</ul>
      </section>
    ))}</div>
  );
}
