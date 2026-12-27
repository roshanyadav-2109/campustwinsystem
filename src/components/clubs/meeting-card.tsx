"use client";
// One meeting as a calendar event (owner, 28 Dec 2026: "like Google Calendar shows a meeting"): a date leaf and the title at the
// top, then one line each, with its picture, for the time, the place, the club and the teacher, and the guests with who came.
import { useState } from "react";
import { State } from "@/components/student/records";
import { Icon } from "@/ui/icon";
import { Btn, btnClass, Input } from "@/ui/parts";
import { StaffFace, StudentFace } from "@/ui/student-name";
import type { Club, Meeting, Register } from "./types";

const FIRST = 12;
const part = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...o }).format(new Date(`${iso}T12:00:00+05:30`));
const Pin = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 21.500c4-4 7-7.400 7-11.300A7 7 0 0 0 5 10.200c0 3.900 3 7.300 7 11.300z" /><circle cx="12" cy="10" r="2.600" /></svg>;
const Line = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => <div className="ev-line"><span aria-hidden="true">{icon}</span><div>{children}</div></div>;

/** Opens the person's own Google Calendar with the meeting filled in; nothing is saved until they press Save there. */
function calendarLink(m: Meeting, club: string) {
  const d = m.date.replaceAll("-", ""), two = (n: number) => String(n).padStart(2, "0");
  let dates: string;
  if (m.time) { const [h, min] = m.time.split(":").map(Number), end = Math.min(h * 60 + min + 60, 1439); dates = `${d}T${two(h)}${two(min)}00/${d}T${two(Math.floor(end / 60))}${two(end % 60)}00`; }
  else { const n = new Date(`${m.date}T00:00:00Z`); n.setUTCDate(n.getUTCDate() + 1); dates = `${d}/${n.toISOString().slice(0, 10).replaceAll("-", "")}`; }
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: `${club}: ${m.topic}`, dates, ctz: "Asia/Kolkata", ...(m.place ? { location: m.place } : {}) })}`;
}

export function MeetingCard({ club, m, time, coming, rows, here, flip, mark }: {
  club: Club; m: Meeting; time: string; /** today or later */ coming: boolean; rows: Register[] | null; here: Set<number>; /** ticks or unticks a member; left out: only to read */ flip?: (id: number) => void; /** what the member or parent sees of their own attendance */ mark?: boolean;
}) {
  const [q, setQ] = useState(""), [shown, setShown] = useState(FIRST);
  const known = m.taken || !!flip, came = rows ? rows.filter((r) => here.has(r.id)).length : 0;
  const found = (rows ?? []).filter((r) => !q.trim() || `${r.name} ${r.class_label ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="ev">
      <div className="ev-top">
        <span className="ev-leaf" aria-hidden="true"><i>{part(m.date, { month: "short" })}</i><b>{part(m.date, { day: "numeric" })}</b></span>
        <div><b>{part(m.date, { weekday: "long", day: "numeric", month: "long" })}</b>{time && <span>{time}</span>}</div>
      </div>
      {coming && <a className={btnClass(32, "secondary", "")} href={calendarLink(m, club.name)} target="_blank" rel="noopener noreferrer"><Icon name="calendar-dots" size={18} />Add to Google Calendar</a>}
      {m.place && <Line icon={<Pin />}>{m.place}</Line>}
      <Line icon={<Icon name="users" size={20} />}>{club.name}</Line>
      {club.teachers.length > 0 && <Line icon={<Icon name="chalkboard" size={20} />}><ul className="ev-lead">{club.teachers.map((t) => <li key={t.id}><StaffFace id={t.id} name={t.name} size={28} />{t.name}</li>)}</ul></Line>}
      {mark && (m.came?.length ?? 0) > 0 && <Line icon={<Icon name="user-check" size={20} />}><ul className="ev-lead">{m.came!.map((c) => <li key={c.name}>{(m.came!.length > 1) && c.name}<State kind={c.present ? "ok" : "no"} word={c.present ? "Present" : "Absent"} full /></li>)}</ul></Line>}
      {rows && (
        <section className="ev-guests" aria-label="Members">
          <header><h3>{rows.length} {rows.length === 1 ? "member" : "members"}</h3>{known && rows.length > 0 && <p><State kind="ok" word={`${came} came`} full /><State kind="no" word={`${rows.length - came} did not`} full /></p>}</header>
          {rows.length > FIRST && <Input type="search" aria-label="Find a member" placeholder="Find a member" value={q} onChange={(e) => { setQ(e.target.value); setShown(FIRST); }} />}
          <ul>{found.slice(0, shown).map((r) => {
            const inside = <><span className="ev-face"><StudentFace id={r.id} name={r.name} size={32} still />{known && <State kind={here.has(r.id) ? "ok" : "no"} word={here.has(r.id) ? "Came" : "Did not come"} />}</span><span className="ev-name"><b>{r.name}</b>{r.class_label && <span>{r.class_label}</span>}</span></>;
            return <li key={r.id}>{flip ? <label>{inside}<input type="checkbox" checked={here.has(r.id)} onChange={() => flip(r.id)} aria-label={`${r.name} came`} /></label> : <div>{inside}</div>}</li>;
          })}</ul>
          {!found.length && <p>{rows.length ? "Nobody by that name." : "No members yet."}</p>}
          {found.length > shown && <div className="more-row"><Btn size={36} onClick={() => setShown((n) => n + 40)}>Show more</Btn></div>}
        </section>
      )}
    </div>
  );
}
