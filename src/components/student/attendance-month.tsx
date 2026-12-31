"use client";
// A school year's attendance as a calendar: a block for each day with its tick, cross or leave sign, one month at a time.
// A press opens the day at the side, where a wrong absence is put right. Computers only; phones keep the list (src/phone).
import { useState } from "react";
import { AttendanceMark, Icon } from "@/ui/kit";
import "@/ui/blocks.css";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export function AttendanceMonth({ rows, signs, open, onOpen, name, word }: {
  rows: { key: string; date: string; status: string }[]; /** which signs are ticked above; none = all */ signs: string[]; open: string | null; onOpen: (key: string) => void;
  name: (month: string) => string; word: (status: string) => string;
}) {
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const [at, setAt] = useState(months.length - 1), month = months[Math.min(at, months.length - 1)];
  const by = new Map(rows.map((r) => [r.date, r])), [y, m] = month.split("-").map(Number);
  const first = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const [today] = useState(() => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));
  const arrow = (by: number, label: string, icon: "caret-left" | "caret-right") => <button type="button" aria-label={label} disabled={!months[at + by]} onClick={() => setAt(at + by)} className="grid size-9 place-items-center rounded-full hover:bg-white disabled:opacity-30"><Icon name={icon} size={18} /></button>;
  return (
    <section className="kc-sec mb-8 rounded-[8px] bg-[var(--k-sec)] p-6 max-lg:hidden" aria-label="Attendance by day">
      <div className="mb-4 flex items-center gap-1"><h2 className="ct-h2 mr-auto" aria-live="polite">{name(month)}</h2>{arrow(-1, "Earlier month", "caret-left")}{arrow(1, "Later month", "caret-right")}</div>
      <div className="ct-month">
        {DAYS.map((x) => <small key={x}>{x}</small>)}
        {Array.from({ length: last }, (_, i) => {
          const date = iso(y, m, i + 1), r = by.get(date), place = i ? undefined : { gridColumnStart: first + 1 }, now = date === today || undefined;
          const quiet = r && signs.length > 0 && !signs.includes(r.status);
          return r && r.status !== "holiday"
            ? <button key={date} type="button" style={{ ...place, opacity: quiet ? .35 : 1 }} data-s={r.status} data-today={now} aria-expanded={open === r.key} aria-label={`${i + 1} ${name(month)}, ${word(r.status)}`} onClick={() => onOpen(r.key)}>{i + 1}{(r.status === "present" || r.status === "absent" || r.status === "leave") && <AttendanceMark status={r.status} />}</button>
            : <div key={date} style={place} data-today={now} title={r ? word(r.status) : undefined}>{i + 1}{r && <Icon name="house" size={16} />}</div>;
        })}
      </div>
    </section>
  );
}
