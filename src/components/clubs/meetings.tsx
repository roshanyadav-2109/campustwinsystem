"use client";
import { useState } from "react";
import { register, removeMeeting, saveAttendance, saveMeeting } from "@/app/dashboard/clubs/actions";
import { day, Records } from "@/components/student/records";
import { Btn, Fld, Input, Note } from "@/ui/parts";
import { Checkbox, ConfirmDialog, FactsTable, SidePanel } from "@/ui/kit";
import type { Act } from "./club";
import type { Club, Meeting, Register } from "./types";

const clock = (t: string | null) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export function Meetings({ club, act }: { club: Club; act: Act }) {
  const [open, setOpen] = useState<string | null>(null); // a meeting, "add" or "edit<id>"
  const [rows, setRows] = useState<Register[] | null>(null);
  const [here, setHere] = useState<Set<number>>(new Set());
  const [gone, setGone] = useState(false);
  const meetings = club.meetings ?? [];
  const now = meetings.find((m) => String(m.id) === open);
  const edit = open?.startsWith("edit") ? meetings.find((m) => `edit${m.id}` === open) : undefined;
  const runs = club.as === "runs" && !club.closed;
  const full = club.as === "runs" || club.as === "manager";
  const show = (k: string | null) => {
    if (act.pending) return;
    act.setProblem(null); setRows(null); setGone(false); setOpen(k);
    const m = meetings.find((x) => String(x.id) === k);
    if (m && full && m.date <= today()) act.make(async () => {
      const r = await register(m.id);
      if (!r.ok) return r.error;
      setRows(r.rows);
      setHere(new Set(r.rows.filter((x) => x.present ?? !m.taken).map((x) => x.id)));
    });
  };
  const attendance = (m: Meeting): React.ReactNode => {
    if (full) return m.taken ? `${m.present} of ${m.total}` : m.date <= today() ? "Not taken" : "";
    return m.came?.map((c) => { const w = c.present ? "Present" : "Absent"; return club.as === "parent" && (club.kids?.length ?? 0) > 1 ? `${c.name}: ${w}` : w; }).join(", ");
  };
  return (
    <div>
      <Records<Meeting> title="Meetings" rows={meetings} rowKey={(m) => String(m.id)} name={(m) => m.topic} page={30} open={open} onOpen={show}
        none={club.can_write ? "No meetings yet. Plan the first one with Plan meeting." : "No meetings yet."}
        right={club.can_write ? <Btn kind="primary" icon="new" onClick={() => show("add")}>Plan meeting</Btn> : undefined}
        cols={[{ head: "Date", cell: (m) => <span className="whitespace-nowrap">{day(m.date)}</span>, width: "16%" }, { head: "About", cell: (m) => <span className="line-clamp-2">{m.topic}</span>, lead: true },
          { head: "Time", cell: (m) => clock(m.time), width: "11%" }, { head: "Place", cell: (m) => m.place, width: "18%" }, { head: full ? "Present" : "Attendance", cell: attendance, width: "16%" }]} />
      <SidePanel open={!!now} title={now?.topic ?? ""} onClose={() => show(null)}>
        {now && (
          <div className="flex flex-col gap-5">
            <FactsTable facts={[["Date", day(now.date)], ["Time", clock(now.time)], ["Place", now.place], ["Attendance", attendance(now)]]} />
            {rows && (
              <form noValidate className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => saveAttendance(now.id, rows.filter((r) => here.has(r.id)).map((r) => r.id), rows.filter((r) => !here.has(r.id)).map((r) => r.id)), () => setOpen(null)); }}>
                <h3 className="t-h2">{runs ? "Tick who came" : "Who came"}</h3>
                {!rows.length && <p>No members to mark.</p>}
                {rows.map((r) => <Checkbox key={r.id} label={r.name} help={r.class_label ?? undefined} disabled={!runs} checked={here.has(r.id)} onChange={(e) => { const next = new Set(here); if (e.target.checked) next.add(r.id); else next.delete(r.id); setHere(next); }} />)}
                {runs && rows.length > 0 && <div><Btn type="submit" kind="primary" disabled={act.pending}>Save attendance</Btn></div>}
              </form>
            )}
            {club.can_write && !now.taken && <div className="flex flex-wrap gap-2"><Btn onClick={() => show(`edit${now.id}`)}>Change meeting</Btn><Btn kind="danger" icon="trash" onClick={() => setGone(true)}>Remove</Btn></div>}
            {act.problem && !gone && <Note ok={false}>{act.problem}</Note>}
          </div>
        )}
      </SidePanel>
      <SidePanel open={open === "add" || !!edit} title={edit ? "Change meeting" : "Plan meeting"} onClose={() => show(null)}>
        {(open === "add" || edit) && <Plan key={open} club={club.id} item={edit ?? null} act={act} done={() => setOpen(null)} />}
      </SidePanel>
      <ConfirmDialog open={gone && !!now} title="Remove this meeting?" confirm="Remove" busy={act.pending} error={act.problem} onClose={() => setGone(false)} onConfirm={() => now && act.run(() => removeMeeting(now.id), () => { setGone(false); setOpen(null); })} />
    </div>
  );
}

function Plan({ club, item, act, done }: { club: number; item: Meeting | null; act: Act; done: () => void }) {
  const [f, setF] = useState({ date: item?.date ?? "", time: item?.time ?? "", place: item?.place ?? "", topic: item?.topic ?? "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); act.run(() => saveMeeting(club, item?.id ?? null, f.date, f.time, f.place, f.topic), done); }}>
      <Fld label="About" htmlFor="cl-topic"><Input id="cl-topic" required maxLength={160} value={f.topic} onChange={(e) => set({ topic: e.target.value })} /></Fld>
      <Fld label="Date" htmlFor="cl-date"><Input id="cl-date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} /></Fld>
      <Fld label="Time" htmlFor="cl-time"><Input id="cl-time" type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} /></Fld>
      <Fld label="Place" htmlFor="cl-place"><Input id="cl-place" maxLength={120} value={f.place} onChange={(e) => set({ place: e.target.value })} /></Fld>
      {act.problem && <Note ok={false}>{act.problem}</Note>}
      <div><Btn type="submit" kind="primary" disabled={act.pending}>Save meeting</Btn></div>
    </form>
  );
}
