"use client";
// The kinds of leave staff can take and the days a year each allows. The office changes them at the side; switching one off keeps
// it on past requests.
import { useId, useState, useTransition } from "react";
import { saveLeaveType, setLeaveTypeActive } from "@/app/dashboard/hr/actions";
import { Facts, PanelButton, Records } from "@/components/student/record-list";
import { Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { Checkbox } from "@/ui/kit";

export type LeaveTypeRow = { id: number; code: string; name: string; daysPerYear: number; isPaid: boolean; active: boolean; chain?: string };
const CHAIN: Record<string, string> = { hod_dean: "Head of Department, then Dean", hod: "Head of Department only", office: "Straight to the office" };

export function LeaveTypesEditor({ types, canEdit, higherEd }: { types: LeaveTypeRow[]; canEdit: boolean; higherEd: boolean }) {
  return (
    <Records label="Kinds of leave" none="No kinds of leave yet." right={canEdit && <PanelButton label="Add a kind of leave" icon="new"><TypeForm higherEd={higherEd} /></PanelButton>}
      columns={[{ label: "Name" }, { label: "Short code", width: "14%" }, { label: "Days a year", width: "14%", align: "right" }, { label: "Pay", width: "12%" }, ...(higherEd ? [{ label: "Who recommends it", width: "28%", wide: true }] : []), { label: "In use", width: "10%" }]}
      rows={types.map((t) => ({
        id: t.id, name: t.name, cells: [t.name, t.code, t.isPaid ? t.daysPerYear : "No limit", t.isPaid ? "Paid" : "Unpaid", ...(higherEd ? [CHAIN[t.chain ?? "hod_dean"]] : []), t.active ? "Yes" : "No"],
        body: canEdit ? <TypeForm key={`${t.id}-${t.active}`} t={t} higherEd={higherEd} /> : <><Facts facts={[["Short code", t.code], ["Days a year", t.isPaid ? t.daysPerYear : "No limit"], ["Pay", t.isPaid ? "Paid" : "Unpaid"], ["In use", t.active ? "Yes" : "No"]]} /><p>Only the office can change this.</p></>,
      }))} />
  );
}

function TypeForm({ t, higherEd }: { t?: LeaveTypeRow; higherEd: boolean }) {
  const id = useId();
  const blank = { code: "", name: "", days: "0", paid: true, chain: "hod_dean" };
  const [f, setF] = useState(t ? { code: t.code, name: t.name, days: String(t.daysPerYear), paid: t.isPaid, chain: t.chain ?? "hod_dean" } : blank);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [pending, start] = useTransition();
  const save = () => {
    setMsg(null);
    start(async () => {
      const res = await saveLeaveType({ id: t?.id ?? null, code: f.code, name: f.name, daysPerYear: Number(f.days), isPaid: f.paid, chain: f.chain });
      if (!res.ok) { setMsg({ text: res.error, ok: false }); return; }
      setMsg({ text: t ? "Saved" : "Added", ok: true });
      if (!t) setF(blank);
    });
  };
  const toggle = () => {
    if (!t) return;
    setMsg(null);
    start(async () => { const res = await setLeaveTypeActive(t.id, !t.active); setMsg(res.ok ? { text: t.active ? "Switched off" : "Switched on", ok: true } : { text: res.error, ok: false }); });
  };
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Fld label="Name" htmlFor={`${id}-n`}><Input required id={`${id}-n`} value={f.name} maxLength={60} placeholder="Maternity leave" onChange={(e) => setF({ ...f, name: e.target.value })} /></Fld>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="Short code" htmlFor={`${id}-c`}><Input required id={`${id}-c`} value={f.code} maxLength={8} placeholder="ML" onChange={(e) => setF({ ...f, code: e.target.value })} /></Fld>
        {f.paid && <Fld label="Days a year" htmlFor={`${id}-d`} hint="Half days work, like 7.5"><Input id={`${id}-d`} type="number" min={0} max={366} step={0.5} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></Fld>}
      </div>
      <Checkbox label="Paid leave" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} />
      {higherEd && <Fld label="Who recommends it" htmlFor={`${id}-ch`}><Select id={`${id}-ch`} value={f.chain} onChange={(e) => setF({ ...f, chain: e.target.value })}>{Object.entries(CHAIN).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Fld>}
      <div className="flex flex-wrap gap-2">
        <Btn type="submit" kind="primary" disabled={pending || !f.name.trim() || !f.code.trim()}>{pending ? "Saving…" : "Save"}</Btn>
        {t && <Btn disabled={pending} onClick={toggle}>{t.active ? "Switch off" : "Switch on"}</Btn>}
      </div>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}
