"use client";
// The sign-up of a calendar event in its side panel (1112): place, time and seats; joining and cancelling; how it was, for those
// who came; and for the office, setting it up. The people and the report are on the event's own page (event-desk.tsx).
import { useState } from "react";
import { Btn, Fld, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox, Choices, StateButton } from "@/ui/kit";
import { PickOne } from "@/components/lead/pick";
import { Facts } from "@/components/student/record-list";
import { day, State, useAct } from "@/components/student/records";
import { joinEvent, leaveEvent, saveSignUp, sayEvent, type SignUp } from "@/app/dashboard/calendar/sign-up-actions";
import { StaffName, StudentFace } from "@/ui/student-name";

export const clock = (t: string | null) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
export const times = (s: { starts: string | null; ends: string | null }) => [clock(s.starts), clock(s.ends)].filter(Boolean).join(" to ");
const full = (s: SignUp) => s.seats != null && (s.taken ?? 0) >= s.seats;
/** One word for the list. */
export function signUpWord(s: SignUp | undefined): string {
  if (!s) return "";
  if (s.people.some((p) => p.reg) || s.parent?.reg) return "Signed up";
  return s.over ? "Over" : !s.open ? "Closed" : full(s) ? "Full" : "Open";
}

export function EventSignUp({ id, s }: { id: number; s: SignUp }) {
  const act = useAct();
  const rows: { key: string; name: string; reg: number | null; came?: boolean | null; said?: boolean; student: number | null; parent: boolean }[] = [
    ...s.people.map((p) => ({ key: `s${p.student_id}`, name: p.name, reg: p.reg, came: p.came, said: p.said, student: p.student_id, parent: false })),
    ...(s.parent ? [{ key: "p", name: "Myself, as a parent", reg: s.parent.reg, came: s.parent.came, said: s.parent.said, student: null, parent: true }] : []),
  ];
  const alone = rows.length === 1 && !rows[0].parent;
  return (
    <div className="space-y-4">
      <Facts facts={[["Place", s.place], ["Time", times(s)], ["Seats left", s.seats != null && Math.max(0, s.seats - (s.taken ?? 0))], ["Signed up", s.runs && s.taken], ["Sign up by", s.join_by && day(s.join_by)], ["Run by", s.organiser && <StaffName key="o" id={s.organiser_staff} name={s.organiser} />]]} />
      {rows.map((r) => (
        <div key={r.key} className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {!alone && <b className="mr-auto flex items-center gap-3 font-semibold"><StudentFace id={r.student} name={r.name} />{r.name}</b>}
            {r.reg ? <State kind={r.came === false ? "word" : "ok"} word={r.came ? "Came" : r.came === false ? "Did not come" : "Signed up"} full />
              : s.open && !full(s) ? <Btn kind={alone ? "primary" : "secondary"} disabled={act.pending} onClick={() => act.run(() => joinEvent(id, r.student, r.parent))}>{act.pending ? "Signing up" : "Sign up"}</Btn>
              : <span>{s.over ? "Over" : full(s) && s.open ? "All the seats are taken" : "Sign-up is closed"}</span>}
            {r.reg && r.came == null && s.open && <Btn size={28} disabled={act.pending} onClick={() => act.run(() => leaveEvent(r.reg!))}>Cancel</Btn>}
          </div>
          {r.reg && r.came && !r.said && <Say guest={r.reg} />}
        </div>
      ))}
      {act.problem && <Note ok={false}>{act.problem}</Note>}
      {s.runs && <Btn href={`/dashboard/calendar/${id}`}>{s.begun ? "Mark who came and write the report" : "See who signed up"}</Btn>}
    </div>
  );
}

function Say({ guest }: { guest: number }) {
  const act = useAct();
  const [rating, setRating] = useState(""), [text, setText] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (rating) act.run(() => sayEvent(guest, Number(rating), text)); }}>
      <Fld label="How was it?"><Choices label="How was it?" required value={rating} onChange={(v) => setRating(v[0])} options={[{ value: "5", label: "Very good" }, { value: "4", label: "Good" }, { value: "3", label: "Fair" }, { value: "2", label: "Poor" }, { value: "1", label: "Very poor" }]} /></Fld>
      <Fld label="Anything to add" htmlFor={`say-${guest}`} hint="Your name is not shown"><Textarea id={`say-${guest}`} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <StateButton type="submit" state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send" working="Sending" done="Sent" disabled={!rating} />
      {act.problem && <Note ok={false}>{act.problem}</Note>}
    </form>
  );
}

/** For those who keep the calendar: add a sign-up to an event, or change it. */
export function SignUpSetup({ id, s, last, staff, college }: { id: number; s?: SignUp; /** the event's last day */ last: string; staff: { id: number; name: string }[]; college: boolean }) {
  const act = useAct();
  const [on, setOn] = useState(false);
  const [f, setF] = useState({ place: s?.place ?? "", starts: s?.starts ?? "", ends: s?.ends ?? "", seats: s?.seats != null ? String(s.seats) : "", joinBy: s?.join_by ?? "", students: s?.students ?? true, parents: s?.parents ?? false, open: s?.is_open ?? true, organiser: s?.organiser_id ?? null });
  const put = (x: Partial<typeof f>) => setF({ ...f, ...x });
  if (!on) return <Btn onClick={() => setOn(true)}>{s ? "Change the sign-up" : "Let people sign up"}</Btn>;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); act.run(() => saveSignUp(id, f), () => setOn(false)); }}>
      <Fld label="Place" htmlFor="su-p"><Input id="su-p" maxLength={160} value={f.place} onChange={(e) => put({ place: e.target.value })} /></Fld>
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Starts at" htmlFor="su-s"><Input id="su-s" type="time" value={f.starts} onChange={(e) => put({ starts: e.target.value })} /></Fld>
        <Fld label="Ends at" htmlFor="su-e"><Input id="su-e" type="time" value={f.ends} onChange={(e) => put({ ends: e.target.value })} /></Fld>
        <Fld label="Seats" htmlFor="su-n" hint="Empty: no limit"><Input id="su-n" inputMode="numeric" value={f.seats} onChange={(e) => put({ seats: e.target.value })} /></Fld>
        <Fld label="Sign up by" htmlFor="su-j"><Input id="su-j" type="date" max={last} value={f.joinBy} onChange={(e) => put({ joinBy: e.target.value })} /></Fld>
      </div>
      {!college && <Fld label="Who can join"><Choices label="Who can join" many value={[...(f.students ? ["s"] : []), ...(f.parents ? ["p"] : [])]} onChange={(v) => put({ students: v.includes("s"), parents: v.includes("p") })} options={[{ value: "s", label: "Students" }, { value: "p", label: "Parents" }]} /></Fld>}
      <PickOne label="Who runs it" placeholder="Name of a staff member" options={staff.map((x) => ({ value: String(x.id), label: x.name }))} value={f.organiser ? String(f.organiser) : ""} onChange={(v) => put({ organiser: v ? Number(v) : null })} />
      {s && <Checkbox label="Sign-up is open" checked={f.open} onChange={(e) => put({ open: e.target.checked })} />}
      <div className="flex gap-2"><Btn type="submit" kind="primary" disabled={act.pending || (!f.students && !f.parents)}>{act.pending ? "Saving" : "Save sign-up"}</Btn><Btn onClick={() => setOn(false)}>Back</Btn></div>
      {act.problem && <Note ok={false}>{act.problem}</Note>}
    </form>
  );
}
