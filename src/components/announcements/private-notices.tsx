"use client";
// Notices to one student (1111): a list of their own on the notices page, never mixed with the class and public ones, and the
// form in the side panel where a staff member finds the student and writes.
import { useEffect, useRef, useState } from "react";
import { Btn, Fld, Input, Note, Textarea } from "@/ui/parts";
import { Checkbox, ConfirmDialog, StateButton } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { day, State, useAct } from "@/components/student/records";
import { findStudents, seenPrivateNotice, sendPrivateNotice, takeBackPrivateNotice, type FoundStudent } from "@/app/dashboard/announcements/private-actions";
import { StaffName, StudentName } from "@/ui/student-name";

export type PrivateNotice = { id: number; as: "sender" | "head" | "student" | "guardian"; title: string; body: string; sent: string; parents: boolean; taken_back: boolean; student: string; student_id?: number; number: string | null; from: string | null; from_id?: number | null;
  read: boolean | null; student_read: string | null; parent_read: string | null };

export function PrivateNotices({ items, staff }: { items: PrivateNotice[]; staff: boolean }) {
  const [seen, setSeen] = useState<number[]>([]);
  if (!items.length) return null;
  const isNew = (n: PrivateNotice) => n.read === false && !seen.includes(n.id);
  const many = staff || new Set(items.map((n) => n.student)).size > 1;
  return (
    <Records flow label="Private notices" title="Private notices" search={items.length > 10 ? "Search private notices" : undefined}
      onOpen={(id) => { const n = items.find((x) => x.id === id); if (n && isNew(n)) { setSeen((s) => [...s, n.id]); void seenPrivateNotice(n.id); } }}
      columns={[{ label: "Date", width: "13%" }, { label: "Notice" }, ...(many ? [{ label: "Student", width: "20%" }] : []), { label: "From", width: "17%" }, { label: "Status", width: "15%" }]}
      rows={items.map((n) => ({
        id: n.id, name: n.title, find: `${n.body} ${n.student} ${n.from ?? ""}`,
        cells: [day(n.sent), isNew(n) ? <b key="t" className="font-semibold">{n.title}</b> : n.title, ...(many ? [<StudentName key="st" id={n.student_id} name={n.student} />] : []), n.from ? <StaffName key="f" id={n.from_id} name={n.from} /> : "",
          staff ? (n.taken_back ? "Taken back" : n.student_read ? "Read" : "Not read yet") : isNew(n) ? <b key="s" className="font-semibold">New</b> : "Read"],
        body: (
          <>
            <p className="whitespace-pre-wrap">{n.body}</p>
            <Facts facts={[["Student", many && <StudentName key="st" id={n.student_id} name={n.student} />], ["Number", n.number], ["From", n.from && <StaffName key="f" id={n.from_id} name={n.from} />], ["Sent", day(n.sent)], ["Seen by", staff ? (n.parents ? "Student and parents" : "Student only") : null],
              ["Student read it", staff && !n.taken_back && (n.student_read ? <State key="s" kind="ok" word={day(n.student_read)} full /> : "Not yet")], ["Parent read it", staff && n.parents && !n.taken_back && (n.parent_read ? <State key="p" kind="ok" word={day(n.parent_read)} full /> : "Not yet")], ["Status", n.taken_back && "Taken back"]]} />
          </>
        ),
        foot: n.as === "sender" && !n.taken_back ? <TakeBack id={n.id} who={n.student} /> : undefined,
      }))} />
  );
}

function TakeBack({ id, who }: { id: number; who: string }) {
  const act = useAct();
  const close = useClosePanel();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Btn onClick={() => setAsking(true)}>Take it back</Btn>
      <ConfirmDialog open={asking} title="Take this notice back?" confirm="Take back" busy={act.pending} error={act.problem} onClose={() => setAsking(false)} onConfirm={() => act.run(() => takeBackPrivateNotice(id), () => { setAsking(false); close(); })}>{who} will not see it any more.</ConfirmDialog>
    </>
  );
}

export function PrivateNoticeButton({ parents }: { parents: boolean }) {
  return <PanelButton kind="secondary" label="Write to one student"><Write parents={parents} /></PanelButton>;
}

function Write({ parents }: { parents: boolean }) {
  const act = useAct();
  const close = useClosePanel();
  const [who, setWho] = useState<FoundStudent | null>(null);
  const [title, setTitle] = useState(""), [body, setBody] = useState(""), [both, setBoth] = useState(false);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (who && !act.pending) act.run(() => sendPrivateNotice(who.id, title, body, both), close, "Sent"); }}>
      {who ? (
        <div className="flex items-center gap-3 rounded-[8px] bg-panel px-4 py-3"><span className="min-w-0 flex-1"><b className="block font-semibold">{who.name}</b><span className="block text-[13px]">{[who.class_label, who.number].filter(Boolean).join(", ")}</span></span><Btn size={28} onClick={() => setWho(null)}>Change</Btn></div>
      ) : <FindStudent onPick={setWho} />}
      <Fld label="Title" htmlFor="pn-title"><Input id="pn-title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Fld>
      <Fld label="Message" htmlFor="pn-body"><Textarea id="pn-body" required rows={6} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} /></Fld>
      {parents && <Checkbox label="Send to the parents too" checked={both} onChange={(e) => setBoth(e.target.checked)} />}
      <p>{both ? "Only the student, the parents, you and the head can read it." : "Only the student, you and the head can read it."}</p>
      <StateButton type="submit" state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Send" working="Sending" done="Sent" disabled={!who || !title.trim() || !body.trim()} />
      {act.problem && <Note ok={false}>{act.problem}</Note>}
    </form>
  );
}

/** Finds a student by name or number among those this person may write to. */
function FindStudent({ onPick }: { onPick: (s: FoundStudent) => void }) {
  const [q, setQ] = useState("");
  const [got, setGot] = useState<{ q: string; rows: FoundStudent[]; error?: string } | null>(null);
  const last = useRef("");
  useEffect(() => {
    const text = q.trim(); last.current = text;
    if (text.length < 2) return;
    const t = setTimeout(async () => { const r = await findStudents(text); if (last.current === text) setGot(r.ok ? { q: text, rows: r.rows } : { q: text, rows: [], error: r.error }); }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const show = got && got.q === q.trim() ? got : null;
  return (
    <div className="flex flex-col gap-2">
      <Fld label="Student" htmlFor="pn-who"><Input id="pn-who" type="search" required autoComplete="off" placeholder="Name or number" value={q} onChange={(e) => setQ(e.target.value)} /></Fld>
      {show?.error ? <Note ok={false}>{show.error}</Note> : show && !show.rows.length ? <p>None of your students match.</p> : show && (
        <ul className="max-h-64 space-y-1 overflow-y-auto">{show.rows.map((s) => <li key={s.id}><button type="button" className="block w-full rounded-[8px] bg-panel px-4 py-2 text-left" onClick={() => onPick(s)}><b className="block font-semibold">{s.name}</b><span className="block text-[13px]">{[s.class_label, s.number].filter(Boolean).join(", ")}</span></button></li>)}</ul>
      )}
    </div>
  );
}
