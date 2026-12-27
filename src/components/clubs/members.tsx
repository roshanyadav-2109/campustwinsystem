"use client";
import { useEffect, useState } from "react";
import { addMembers, decideRequests, findStudents, removeMember, setTitle } from "@/app/dashboard/clubs/actions";
import { day, Line, Records } from "@/components/student/records";
import { Btn, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Checkbox, FactsTable, SidePanel } from "@/ui/kit";
import type { Act } from "./club";
import type { Club, Member, Picker, Request } from "./types";
import { StudentName } from "@/ui/student-name";

export function Members({ club, act }: { club: Club; act: Act }) {
  const [tick, setTick] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null); // "m<id>" a member, "refuse" the ticked requests
  const [reason, setReason] = useState("");
  const [title, setName] = useState("");
  const runs = club.as === "runs" && !club.closed;
  const members = club.members ?? [], requests = club.requests ?? [];
  const now = members.find((m) => `m${m.id}` === open);
  const show = (k: string | null) => { if (act.pending) return; act.setProblem(null); setReason(""); setName(members.find((m) => `m${m.id}` === k)?.title ?? ""); setOpen(k); };
  const done = () => { setOpen(null); setTick(new Set()); setReason(""); };
  const picked = [...tick].map(Number).filter((id) => requests.some((r) => r.id === id));
  return (
    <div>
      {!club.closed && (club.as === "runs" || club.can_manage) && <div className="mb-4"><Btn kind="primary" icon="new" onClick={() => show("add")}>Add students</Btn></div>}
      {!!club.not_stayed && <Line>{club.not_stayed} from last year have not said they are staying on.</Line>}
      {requests.length > 0 && (
        <div className="mb-9">
          <Records<Request> title="Asking to join" named rows={requests} rowKey={(r) => String(r.id)} name={(r) => r.name} none="" page={50}
            tick={runs ? { can: () => true, on: tick, set: setTick } : undefined}
            bar={picked.length > 0 ? <div className="mb-4 flex flex-wrap items-center gap-3"><Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => decideRequests(club.id, picked, true, ""), done)}>Accept {picked.length}</Btn><Btn disabled={act.pending} onClick={() => show("refuse")}>Refuse {picked.length}</Btn>{act.problem && open === null && <Note ok={false}>{act.problem}</Note>}</div> : undefined}
            cols={[{ head: "Name", cell: (r) => <StudentName id={r.student_id} name={r.name} />, lead: true }, { head: "Class", cell: (r) => r.cls, width: "26%" }, { head: "Asked on", cell: (r) => day(r.asked), width: "20%" }]} />
        </div>
      )}
      <Records<Member> title="Members" named={requests.length > 0} rows={members} rowKey={(m) => `m${m.id}`} name={(m) => m.name} page={50}
        none={runs ? "No members yet. Add students, or let them ask to join in Edit club." : "No members yet."}
        open={open} onOpen={runs ? show : undefined}
        cols={[{ head: "Name", cell: (m) => <StudentName id={m.student_id} name={m.name} />, lead: true }, { head: "Class", cell: (m) => m.cls, width: "26%" }, { head: "Office bearer", cell: (m) => m.title, width: "24%" }]} />
      <SidePanel open={open === "add"} title="Add students" onClose={() => show(null)}>
        {open === "add" && <Add club={club} act={act} done={done} />}
      </SidePanel>
      <SidePanel open={open === "refuse"} title={`Refuse ${picked.length}`} onClose={() => show(null)}>
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); act.run(() => decideRequests(club.id, picked, false, reason), done); }}>
          <Fld label="Reason" htmlFor="cl-refuse"><Textarea id="cl-refuse" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
          {act.problem && <Note ok={false}>{act.problem}</Note>}
          <div><Btn type="submit" kind="primary" disabled={act.pending || !reason.trim()}>Refuse</Btn></div>
        </form>
      </SidePanel>
      <SidePanel open={!!now} title={now?.name ?? ""} onClose={() => show(null)}>
        {now && (
          <div className="flex flex-col gap-6">
            <FactsTable facts={[["Class", now.cls], ["Office bearer", now.title]]} />
            <form noValidate className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => setTitle(now.id, title), done); }}>
              <Fld label="Office bearer title" htmlFor="cl-title" hint="Empty for none"><Input id="cl-title" list="cl-titles" maxLength={60} value={title} onChange={(e) => setName(e.target.value)} /></Fld>
              <datalist id="cl-titles"><option value="President" /><option value="Secretary" /></datalist>
              <div><Btn type="submit" kind="primary" disabled={act.pending}>Save title</Btn></div>
            </form>
            <form noValidate className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); act.run(() => removeMember(now.id, reason), done); }}>
              <Fld label="Reason for removing" htmlFor="cl-remove"><Textarea id="cl-remove" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
              <div><Btn type="submit" kind="danger" disabled={act.pending || !reason.trim()}>Remove from club</Btn></div>
            </form>
            {act.problem && <Note ok={false}>{act.problem}</Note>}
          </div>
        )}
      </SidePanel>
    </div>
  );
}

/** Pick students by class (or programme) and name; several at once. */
function Add({ club, act, done }: { club: Club; act: Act; done: () => void }) {
  const [picker, setPicker] = useState<Picker | null>(null);
  const [choice, setChoice] = useState(0);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const find = (c: number) => act.make(async () => {
    const r = await findStudents(club.id, c || null, club.higher_ed, q);
    if (!r.ok) return r.error;
    setPicker(r.picker);
  });
  useEffect(() => { find(0); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = picker?.students ?? [];
  const all = rows.length > 0 && rows.every((s) => picked.has(s.id));
  return (
    <div className="flex flex-col gap-4">
      <form noValidate className="flex flex-col gap-3" role="search" onSubmit={(e) => { e.preventDefault(); find(choice); }}>
        <Fld label={club.higher_ed ? "Programme" : "Class"} htmlFor="cl-in"><Select id="cl-in" value={choice} onChange={(e) => { const c = Number(e.target.value); setChoice(c); find(c); }}>
          <option value={0}>All</option>{picker?.choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select></Fld>
        <Fld label="Name" htmlFor="cl-q"><Input id="cl-q" type="search" maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} /></Fld>
        <div><Btn type="submit" disabled={act.pending}>Find</Btn></div>
      </form>
      {picker?.free != null && <p>{picker.free} seats free</p>}
      {picker && !rows.length && <p>No students to add here.</p>}
      {rows.length > 1 && <Checkbox label="Choose all shown" checked={all} onChange={() => setPicked(new Set(all ? [] : rows.map((s) => s.id)))} />}
      <div className="flex flex-col gap-1">
        {rows.map((s) => <Checkbox key={s.id} label={s.name} help={s.cls ?? undefined} checked={picked.has(s.id)} onChange={(e) => { const next = new Set(picked); if (e.target.checked) next.add(s.id); else next.delete(s.id); setPicked(next); }} />)}
      </div>
      {rows.length === 200 && <p>Showing the first 200. Choose a {club.higher_ed ? "programme" : "class"} or type a name.</p>}
      {act.problem && <Note ok={false}>{act.problem}</Note>}
      {picked.size > 0 && <div><Btn kind="primary" disabled={act.pending} onClick={() => act.run(() => addMembers(club.id, [...picked]), done)}>Add {picked.size}</Btn></div>}
    </div>
  );
}
