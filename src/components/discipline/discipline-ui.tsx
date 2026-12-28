"use client";
// Discipline: what is open first, one table; a row opens the incident with the action taken; recording one opens in the same panel.
import { useState } from "react";
import { recordIncident, updateIncident } from "@/app/dashboard/discipline/actions";
import { Facts, PanelButton, useClosePanel, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, day, useAct } from "@/components/student/records";
import { PickOne } from "@/components/lead/pick";
import { Face, Btn, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import { StaffName } from "@/ui/student-name";

export const CATEGORY_LABEL: Record<string, string> = {
  conduct: "Conduct", attendance: "Attendance", bullying: "Bullying", property: "Damage to property", safety: "Safety", academic: "Academic honesty", other: "Other",
};
export type IncidentRow = { id: number; on: string; category: string; description: string; action: string | null; status: "open" | "closed"; student: string; photo: string | null; gender: string | null; by: string; byId?: number | null; mine: boolean };
type Student = { id: number; label: string };

function IncidentForm({ students, today, done }: { students: Student[]; today: string; done: (words: string) => void }) {
  const close = useClosePanel();
  const { pending, run, problem } = useAct();
  const [studentId, setStudentId] = useState("");
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState("conduct");
  const [description, setDescription] = useState("");
  const [action, setAction] = useState("");
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => recordIncident({ studentId: Number(studentId), date, category, description, action }), () => { done("Incident recorded."); close(); }); }}>
      <PickOne label="Student" options={students.map((s) => ({ value: String(s.id), label: s.label }))} value={studentId} onChange={setStudentId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="Date" htmlFor="di-date"><Input id="di-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></Fld>
        <Fld label="Category" htmlFor="di-cat"><Select required id="di-cat" value={category} onChange={(e) => setCategory(e.target.value)}>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Fld>
      </div>
      <Fld label="What happened" htmlFor="di-desc"><Textarea id="di-desc" rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} required /></Fld>
      <Fld label="Action taken" htmlFor="di-action"><Textarea id="di-action" rows={2} maxLength={1000} value={action} onChange={(e) => setAction(e.target.value)} /></Fld>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !studentId || description.trim().length < 3}>{pending ? "Saving" : "Record incident"}</Btn>
    </form>
  );
}

function Action({ row, done }: { row: IncidentRow; done: (words: string) => void }) {
  const { pending, run, problem } = useAct();
  const [text, setText] = useState(row.action ?? "");
  const save = (next: "open" | "closed", words: string) => run(() => updateIncident(row.id, { action: text, status: next }), () => done(words));
  return (
    <div className="space-y-4">
      <Fld label="Action taken" htmlFor="di-act"><Textarea id="di-act" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      {problem && <Note ok={false}>{problem}</Note>}
      <div className="flex flex-wrap gap-2">
        {row.status === "open"
          ? <><Btn kind="primary" disabled={pending} onClick={() => save("closed", "Incident closed.")}>Save and close it</Btn><Btn disabled={pending} onClick={() => save("open", "Action saved.")}>Save the action</Btn></>
          : <><Btn disabled={pending} onClick={() => save("closed", "Action saved.")}>Save the action</Btn><Btn disabled={pending} onClick={() => save("open", "Incident opened again.")}>Open it again</Btn></>}
      </div>
    </div>
  );
}

export function DisciplineLog({ rows, students, today, canRecord }: { rows: IncidentRow[]; students: Student[]; today: string; canRecord: boolean }) {
  const [open, setOpen] = usePanelOpen<string>(null);
  const { said, setSaid, hush } = useAct();
  const now = rows.find((r) => String(r.id) === open) ?? null;
  const done = (text: string) => setSaid({ ok: true, text });
  const some = rows.some((r) => r.status === "open");
  const status = (r: IncidentRow) => <State kind={r.status === "open" ? "act" : "word"} word={r.status === "open" ? "Open" : "Closed"} />;
  return (
    <>
      <PageHead title="Discipline">{canRecord && students.length > 0 && <PanelButton label="Record an incident"><IncidentForm students={students} today={today} done={done} /></PanelButton>}</PageHead>
      <Records<IncidentRow> title="Incidents" rows={rows} page={25} none="No incidents recorded." rowKey={(r) => String(r.id)} name={(r) => r.student} open={open} onOpen={setOpen}
        filters={[
          { key: "status", label: "Show", all: "All", start: some ? "open" : "", options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }], test: (r, v) => r.status === v },
          { key: "cat", label: "Category", all: "All", options: Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label })), test: (r, v) => r.category === v },
        ]}
        cols={[
          { head: "Date", width: "140px", cell: (r) => day(r.on) }, { head: "Student", lead: true, width: "22%", cell: (r) => <span className="flex items-center gap-3"><Face name={r.student} photo={r.photo} gender={r.gender} size={28} />{r.student}</span> }, { head: "Category", width: "17%", cell: (r) => CATEGORY_LABEL[r.category] ?? r.category },
          { head: "What happened", cell: (r) => <span className="line-clamp-1">{r.description}</span> }, { head: "Status", width: "120px", cell: status },
        ]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.student ?? ""}>
        {now && <div key={now.id} className="space-y-6">
          <Facts facts={[["Status", status(now)], ["Date", day(now.on)], ["Category", CATEGORY_LABEL[now.category] ?? now.category], ["Recorded by", now.by && <StaffName key="by" id={now.byId} name={now.by} />], ["Action taken", now.mine ? null : now.action]]} />
          <p className="whitespace-pre-wrap">{now.description}</p>
          {now.mine && <Action row={now} done={done} />}
        </div>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
