"use client";
import { useEffect, useState } from "react";
import { Sign } from "@/ui/kit";
import "@/ui/blocks.css";
import type { Period } from "@/components/dashboards/student-home-views";

const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const clock = (hm: string) => { const [h, m] = hm.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}`; };
const ampm = (hm: string) => `${clock(hm)} ${toMin(hm) < 720 ? "am" : "pm"}`;
const minutesNow = () => Math.floor((Date.now() / 60_000 + 330) % 1440); // India time
const span = (n: number) => (n < 60 ? [`${n}`, "min"] : [`${Math.floor(n / 60)}`, `${n >= 120 ? "hours" : "hour"}${n % 60 ? ` ${n % 60} min` : ""}`]);

// The class that is on, or the next one, with what follows. The page may stay open for hours, so the time moves on.
export function ClassesToday({ periods, now: start }: { periods: Period[]; now: number }) {
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(minutesNow()), 20_000);
    return () => clearInterval(t);
  }, []);
  const timed = periods.filter((p) => p.start && p.end);
  const list = timed.length ? timed : periods; // a timetable without bell times still lists the day
  const at = timed.findIndex((p) => toMin(p.start!) <= now && now < toMin(p.end!));
  const next = timed.findIndex((p) => toMin(p.start!) > now);
  const cur = at >= 0 ? timed[at] : next >= 0 ? timed[next] : null;
  const on = at >= 0;
  const [big, unit] = cur ? span(on ? toMin(cur.end!) - now : toMin(cur.start!) - now) : ["", ""];
  // every class of the day as a block (owner, 31 Dec 2026): the subject large, its time, the room as a chip
  return (
    <ol className="ct-hours" aria-label="Classes today">
      {list.map((p) => {
        const live = on && p === cur, soon = !on && p === cur, done = !live && !!p.end && toMin(p.end) <= now;
        return (
          <li key={p.period} data-state={live ? "now" : done ? "done" : "next"}>
            <b title={p.subject ?? undefined}>{p.subject ?? "Free period"}</b>
            <time>{p.start ? `${clock(p.start)}${p.end ? ` to ${ampm(p.end)}` : ""}` : `Period ${p.period}`}</time>
            {(live || soon || p.room) && <span className="ct-chips">{live && <span className="is-now">{big} {unit} left</span>}{soon && <span>In {big} {unit}</span>}{p.room && <span>{p.room}</span>}</span>}
            {done && <span className="ct-hours-sign"><Sign kind="ok" size={18} /><span className="sr-only">Over</span></span>}
          </li>
        );
      })}
    </ol>
  );
}
