"use client";
/* eslint-disable @next/next/no-img-element -- small fixed pictures, already sized and compressed */
import { useEffect, useState } from "react";
import Link from "@/components/ui/hover-link";
import { Icon } from "./icon";
import type { Period } from "@/components/dashboards/student-home-views";
import s from "./home.module.css";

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
  const after = cur ? list.slice((on ? at : next) + 1, (on ? at : next) + 5) : list.slice(timed.length ? -4 : 0, timed.length ? undefined : 4);
  const name = (p: Period) => p.subject ?? "Free period";
  const total = cur && on ? toMin(cur.end!) - toMin(cur.start!) : 0;
  const [big, unit] = cur ? span(on ? toMin(cur.end!) - now : toMin(cur.start!) - now) : ["", ""];
  return (
    <div className={s.day}>
      <div className="min-w-0">
        <div className={s.who}>
          <img className={s.face} src={`/art/home/face-${on ? "focused" : cur || !timed.length ? "fresh" : "done"}.webp`} alt="" width={44} height={44} />
          <div className="min-w-0">
            <h3 title={cur ? name(cur) : undefined}>{cur ? name(cur) : timed.length ? "Done for today" : `${list.length} ${list.length === 1 ? "class" : "classes"}`}</h3>
            {cur?.room && <p title={cur.room}>{cur.room}</p>}
          </div>
        </div>
        {cur && (
          <div className={s.run}>
            <b>{big}</b> {unit} {on ? "left" : "to go"}
            {on ? (
              <>
                <div className={s.bar} role="img" aria-label={`${now - toMin(cur.start!)} of ${total} minutes done`}><i style={{ width: `${((now - toMin(cur.start!)) / total) * 100}%` }} /></div>
                <p><span>{ampm(cur.start!)}</span><span>{ampm(cur.end!)}</span></p>
              </>
            ) : <p className="mt-2"><span>{ampm(cur.start!)} to {ampm(cur.end!)}</span></p>}
          </div>
        )}
      </div>
      <div className="min-w-0">
        {after.length > 0 && (
          <ol aria-label={cur ? "Next" : "Classes"}>
            {after.map((p) => (
              <li key={p.period} className={s.cl}>
                <time>{p.start ? clock(p.start) : p.period}</time><i aria-hidden />
                <span title={name(p)}>{name(p)}</span>{p.room && <small title={p.room}>{p.room}</small>}
              </li>
            ))}
          </ol>
        )}
        <Link prefetch={false} href="/dashboard/schedule" className={s.foot}>{list.length === 1 ? "Schedule" : `All ${list.length} classes`}<Icon name="chevron-right" size={14} /></Link>
      </div>
    </div>
  );
}
