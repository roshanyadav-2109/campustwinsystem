"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { saveCsv } from "@/components/accreditation/csv";
import { Kpi, Note, StatusDot, inr, day } from "@/components/graduation/bits";
import type { Batch } from "@/components/graduation/staff-graduation";
import { loadClearance, openClearance, refreshClearance, markClearance, closeClearance, saveDept, ensureDepts, type BoardRow, type Dept } from "@/app/dashboard/graduation/actions";

type Run = { id: number; status: string; closes_on: string | null; refreshed_at: string | null };
const SOURCE: Record<string, string> = { none: "Marked by hand", library: "Library books and fines", hostel: "Room not vacated", mess: "Unpaid mess bills",
  transport: "Bus route and bus pass", fees: "Unpaid fee invoices", exams: "Exam cell matters", placement: "Placement cell" };
// 0945: each department marks in the product it works in; CampusTwin shows their state and marks only its own
const HOME: Record<string, string> = { ops: "Marked in Eternity Operations", finance: "Marked in Eternity Finance", placement: "Marked in Eternity Placement" };
const BY: Record<string, string> = { ops: "in Operations", finance: "in Finance", placement: "in Placement" };
const TYPES = ["librarian", "student_affairs", "finance_head", "dept_head", "exams_head", "exams_deputy", "exams_staff", "dean", "advisor", "office_staff", "service"];

// Clearance (no-dues) for a batch: every department's state per student; each department marks its own column.
export function ClearancePanel({ batch, admin }: { batch: Batch; admin: boolean }) {
  const [run, setRun] = useState<Run | null>(null);
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const [depts, setDepts] = useState<Dept[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dept, setDept] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [closes, setCloses] = useState("");

  const reload = () => start(async () => {
    const r = await loadClearance(batch.id);
    if (!r.ok) { setError(r.error); return; }
    setError(null); setRun(r.run); setRows(r.rows); setDepts(r.depts);
    setDept((d) => d ?? r.depts.find((x) => x.can_mark && x.active)?.id ?? null);
  });
  useEffect(() => { reload(); }, [batch.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (f: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) => start(async () => {
    const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
    if (r.ok) { setPicked(new Set()); const x = await loadClearance(batch.id); if (x.ok) { setRun(x.run); setRows(x.rows); setDepts(x.depts); } }
  });

  const active = depts.filter((d) => d.active);
  const markable = active.filter((d) => d.can_mark);
  const shown = useMemo(() => (rows ?? []).filter((r) => !onlyOpen || !r.all_clear), [rows, onlyOpen]);
  if (error) return <Note tone="bad">{error}</Note>;
  if (!rows) return <p className="text-[13px] text-ink-500">Loading</p>;

  if (!run) {
    return (
      <div className="space-y-4">
        <Note>No clearance for this batch yet.{admin ? " Starting one makes a row for every student and department, and fills in dues already on record (fees, library, hostel, mess, transport, exam cell). Hostel, mess and transport mark in Eternity Operations, accounts in Eternity Finance when fees are kept there, the placement cell in Eternity Placement." : " The Registrar starts it."}</Note>
        {admin && (
          <Card><CardHeader title="Start the clearance" /><CardBody className="flex flex-wrap items-end gap-3">
            <label className="block"><span className="t-label mb-1.5 block">Departments clear by</span><Input type="date" value={closes} onChange={(e) => setCloses(e.target.value)} /></label>
            <label className="block min-w-64 flex-1"><span className="t-label mb-1.5 block">Note for departments</span><Input value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <Button size="sm" disabled={pending} onClick={() => act(() => openClearance(batch.id, closes, note))}>Start clearance</Button>
          </CardBody></Card>
        )}
        {admin && <DeptSettings depts={depts} onChanged={reload} />}
      </div>
    );
  }

  const ticked = (rows ?? []).filter((r) => picked.has(r.student_id)).map((r) => r.items.find((i) => i.dept_id === dept)?.id).filter((x): x is number => !!x);
  const clear = rows.filter((r) => r.all_clear).length;
  const totalDue = rows.reduce((a, r) => a + Number(r.dues || 0), 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="All clear" value={clear.toLocaleString("en-IN")} />
        <Kpi label="Still open" value={(rows.length - clear).toLocaleString("en-IN")} />
        <Kpi label="Amount due" value={inr(totalDue) || "₹0"} />
      </div>
      <p className="text-[13px] text-ink-500">
        {run.status === "open" ? <StatusDot tone="ok">Open</StatusDot> : <StatusDot tone="none">Closed</StatusDot>}
        {run.closes_on && <> Departments clear by {day(run.closes_on)}.</>}
        {run.refreshed_at && <> Dues last checked {new Date(run.refreshed_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.</>}
      </p>
      <Card>
        <CardHeader title="Clearance" action={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Only students not clear</label>
            {run.status === "open" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => act(() => refreshClearance(run.id))}>Check dues again</Button>}
            <Button size="sm" variant="subtle" onClick={() => saveCsv(`clearance-${batch.name}.csv`, ["Name", "Admission no", ...active.map((d) => d.name), "All clear", "Amount due"],
              shown.map((r) => [r.full_name, r.admission_no, ...active.map((d) => { const i = r.items.find((x) => x.dept_id === d.id); return i ? `${i.status}${i.amount ? ` ${i.amount}` : ""}${i.note ? ` (${i.note})` : ""}` : ""; }), r.all_clear ? "Yes" : "No", r.dues]))}>Download CSV</Button>
            {admin && <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => closeClearance(run.id, run.status !== "open"))}>{run.status === "open" ? "Close clearance" : "Reopen"}</Button>}
          </div>} />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-[13.5px]">
            <thead className="bg-[#f1f1f2] text-left text-[13px] text-ink-500">
              <tr>
                {markable.length > 0 && run.status === "open" && <th className="w-8 px-3 py-2"><input type="checkbox" aria-label="Tick everyone shown" checked={shown.length > 0 && shown.every((r) => picked.has(r.student_id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((r) => r.student_id)) : new Set())} /></th>}
                <th className="px-3 py-2 font-medium">Student</th>
                {active.map((d) => <th key={d.id} className={`px-3 py-2 font-medium ${d.id === dept ? "text-ink-900" : ""}`}>{d.name}
                  {d.home && HOME[d.home] && <div className="text-[11.5px] font-normal text-muted">{HOME[d.home].replace("Marked in Eternity ", "In ")}</div>}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.student_id} className="border-t border-hair align-top">
                  {markable.length > 0 && run.status === "open" && <td className="px-3 py-2"><input type="checkbox" aria-label={`Tick ${r.full_name}`} checked={picked.has(r.student_id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(r.student_id); else n.delete(r.student_id); setPicked(n); }} /></td>}
                  <td className="px-3 py-2">{r.full_name}<div className="text-[12px] text-muted">{r.admission_no}</div></td>
                  {active.map((d) => {
                    const i = r.items.find((x) => x.dept_id === d.id);
                    if (!i) return <td key={d.id} className="px-3 py-2 text-muted">Not in this run</td>;
                    return (
                      <td key={d.id} className="px-3 py-2">
                        {i.status === "clear" ? <StatusDot tone="ok">Clear</StatusDot> : i.status === "due" ? <StatusDot tone="bad">Due{i.amount ? ` ${inr(i.amount)}` : ""}</StatusDot> : <StatusDot tone="none">Waiting</StatusDot>}
                        {i.note && <div className="max-w-52 text-[12px] text-ink-500">{i.note}</div>}
                        {i.manual && <div className="text-[12px] text-muted">by the department{i.by && BY[i.by] ? ` ${BY[i.by]}` : ""}</div>}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={active.length + 2} className="px-3 py-6 text-center text-ink-500">{rows.length ? "Everyone shown is clear." : "No students in this batch."}</td></tr>}
            </tbody>
          </table>
        </CardBody>
      </Card>
      {markable.length > 0 && run.status === "open" && (
        <Card><CardHeader title="Mark ticked students" /><CardBody className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block"><span className="t-label mb-1.5 block">Department</span>
              <Select required value={dept ?? ""} onChange={(e) => setDept(Number(e.target.value))}>{markable.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></label>
            <label className="block w-36"><span className="t-label mb-1.5 block">Amount due (₹)</span><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="block min-w-64 flex-1"><span className="t-label mb-1.5 block">Note</span><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lab coat not returned" /></label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending || !ticked.length} onClick={() => act(() => markClearance(ticked, "clear", "", note))}>Mark {ticked.length} clear</Button>
            <Button size="sm" variant="subtle" disabled={pending || !ticked.length} onClick={() => act(() => markClearance(ticked, "due", amount, note))}>Mark due</Button>
            <Button size="sm" variant="ghost" disabled={pending || !ticked.length} onClick={() => act(() => markClearance(ticked, "automatic", "", ""))}>Back to automatic</Button>
          </div>
          <p className="text-[12px] text-muted">A department&apos;s mark overrides the automatic check until set back to automatic.</p>
        </CardBody></Card>
      )}
      {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
      {admin && <DeptSettings depts={depts} onChanged={reload} />}
    </div>
  );
}

function DeptSettings({ depts, onChanged }: { depts: Dept[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [name, setName] = useState("");
  if (!open) return <div><Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Clearance departments</Button></div>;
  const run = (f: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) => start(async () => { const r = await f(); setMsg(r.ok ? null : r.error); if (r.ok) onChanged(); });
  return (
    <Card>
      <CardHeader title="Clearance departments" action={<Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Hide</Button>} />
      <CardBody className="space-y-3 text-[13px]">
        {!depts.length && <div className="flex items-center gap-3"><span className="text-ink-500">No departments yet.</span><Button size="sm" disabled={pending} onClick={() => run(ensureDepts)}>Add the usual departments</Button></div>}
        {depts.map((d) => <DeptRow key={d.id} d={d} pending={pending} onSave={(x) => run(() => saveDept(x))} />)}
        <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
          <label className="block"><span className="t-label mb-1.5 block">New department</span><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Training and placement" /></label>
          <Button size="sm" variant="subtle" disabled={pending || !name.trim()} onClick={() => run(async () => { const r = await saveDept({ id: null, name, code: name, source: "none", accessTypes: [], active: true }); if (r.ok) setName(""); return r; })}>Add</Button>
        </div>
        <p className="text-[12px] text-muted">Ticked positions mark a department here. The Registrar, the Controller of Examinations and the head mark every department here. Hostel, mess and transport are marked in Eternity Operations, accounts in Eternity Finance when fees are kept there, the placement cell in Eternity Placement. Changes apply to rows added after a new check.</p>
        {msg && <p className="text-down">{msg}</p>}
      </CardBody>
    </Card>
  );
}

function DeptRow({ d, pending, onSave }: { d: Dept; pending: boolean; onSave: (x: { id: number; name: string; code: string; source: string; accessTypes: string[]; active: boolean }) => void }) {
  const [name, setName] = useState(d.name);
  const [types, setTypes] = useState<string[]>(d.access_types);
  const [active, setActive] = useState(d.active);
  return (
    <div className="grid gap-2 border-t border-hair pt-3 sm:grid-cols-[220px_1fr_auto]">
      <div><Input required value={name} onChange={(e) => setName(e.target.value)} /><div className="mt-1 text-[12px] text-muted">{SOURCE[d.source] ?? d.source}</div></div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {d.home && HOME[d.home] ? <span className="text-ink-500">{HOME[d.home]}</span>
          : TYPES.map((t) => <label key={t} className="flex items-center gap-1"><input type="checkbox" checked={types.includes(t)} onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))} />{t.replace(/_/g, " ")}</label>)}
        <label className="flex items-center gap-1 font-medium"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />In use</label>
      </div>
      <Button size="sm" variant="subtle" disabled={pending} onClick={() => onSave({ id: d.id, name, code: d.code, source: d.source, accessTypes: types, active })}>Save</Button>
    </div>
  );
}
