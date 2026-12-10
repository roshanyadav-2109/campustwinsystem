"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Tabs, Note } from "@/components/graduation/bits";
import { AuditPanel } from "@/components/graduation/audit-panel";
import { ClearancePanel } from "@/components/graduation/clearance-panel";
import { ConvocationPanel, type Convocation } from "@/components/graduation/convocation-panel";
import { RulesPanel } from "@/components/graduation/rules-panel";
import { EntryPanel } from "@/components/graduation/entry-panel";
import { NepPanel } from "@/components/graduation/nep-panel";
import { createBatch } from "@/app/dashboard/graduation/actions";

export type Batch = { id: number; name: string; programme_id: number; programme: string; class_name: string; year: string };
export type Opt = { id: number; label: string };
export type ClassOpt = { id: number; label: string; programme_id: number };

const TABS = [["audit", "Degree audit"], ["clearance", "Clearance"], ["convocation", "Convocation"], ["rules", "Rules"], ["entry", "Lateral entry"], ["nep", "NEP options"]] as const;
type Tab = (typeof TABS)[number][0];

export function StaffGraduation(props: {
  admin: boolean; reader: boolean; batches: Batch[]; programmes: Opt[]; classes: ClassOpt[]; years: Opt[]; currentYear: number | null;
  courses: Opt[]; convocations: Convocation[]; initialTab?: string; initialBatch?: number;
}) {
  const visible = props.reader ? TABS.filter(([k]) => (k !== "rules" && k !== "entry") || props.admin) : TABS.filter(([k]) => k === "clearance");
  const [tab, setTab] = useState<Tab>((visible.find(([k]) => k === props.initialTab)?.[0] ?? visible[0][0]) as Tab);
  const [batchId, setBatchId] = useState<number | null>(props.batches.find((b) => b.id === props.initialBatch)?.id ?? props.batches[0]?.id ?? null);
  const batch = props.batches.find((b) => b.id === batchId) ?? null;

  return (
    <div className="space-y-4">
      <Tabs tabs={visible} value={tab} onChange={setTab} />
      {tab !== "rules" && tab !== "entry" && tab !== "convocation" && tab !== "nep" && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-64">
            <span className="t-label mb-1.5 block">Batch</span>
            <Select value={batchId ?? ""} onChange={(e) => setBatchId(Number(e.target.value) || null)}>
              {!props.batches.length && <option value="">No batches yet</option>}
              {props.batches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.programme}, {b.class_name}, {b.year})</option>)}
            </Select>
          </label>
        </div>
      )}
      {tab === "audit" && (
        <>
          {props.admin && <NewBatch programmes={props.programmes} classes={props.classes} years={props.years} currentYear={props.currentYear} />}
          {batch ? <AuditPanel key={batch.id} batch={batch} admin={props.admin} /> : <Note>Add a batch first: the final-year class of a programme in a year.</Note>}
        </>
      )}
      {tab === "clearance" && (batch ? <ClearancePanel key={batch.id} batch={batch} admin={props.admin} /> : <Note>No batch to clear yet. The Registrar adds batches under Degree audit.</Note>)}
      {tab === "convocation" && <ConvocationPanel convocations={props.convocations} batches={props.batches} admin={props.admin} />}
      {tab === "rules" && props.admin && <RulesPanel programmes={props.programmes} courses={props.courses} />}
      {tab === "entry" && props.admin && <EntryPanel programmes={props.programmes} courses={props.courses} />}
      {tab === "nep" && <NepPanel admin={props.admin} programmes={props.programmes} courses={props.courses} years={props.years} />}
    </div>
  );
}

function NewBatch({ programmes, classes, years, currentYear }: { programmes: Opt[]; classes: ClassOpt[]; years: Opt[]; currentYear: number | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const progClasses = classes.filter((c) => c.programme_id === prog);
  const [cls, setCls] = useState<number>(progClasses[progClasses.length - 1]?.id ?? 0);
  const [year, setYear] = useState<number>(currentYear ?? years[0]?.id ?? 0);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <div><Button size="sm" variant="subtle" onClick={() => setOpen(true)}>Add a batch</Button></div>;
  return (
    <Card>
      <CardHeader title="Add a batch" />
      <CardBody className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="block"><span className="t-label mb-1.5 block">Programme</span>
            <Select required value={prog} onChange={(e) => { const p = Number(e.target.value); setProg(p); const pc = classes.filter((c) => c.programme_id === p); setCls(pc[pc.length - 1]?.id ?? 0); }}>
              {programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </Select></label>
          <label className="block"><span className="t-label mb-1.5 block">Final-year class</span>
            <Select required value={cls} onChange={(e) => setCls(Number(e.target.value))}>
              {!progClasses.length && <option value={0}>No class for this programme</option>}
              {progClasses.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select></label>
          <label className="block"><span className="t-label mb-1.5 block">Year</span>
            <Select required value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select></label>
          <label className="block"><span className="t-label mb-1.5 block">Name</span><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="2023-27 B.Tech CSE" /></label>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={pending || !cls} onClick={() => start(async () => { const r = await createBatch({ programmeId: prog, classId: cls, yearId: year, name }); setMsg(r.ok ? { ok: true, text: r.message ?? "Added." } : { ok: false, text: r.error }); if (r.ok) { setOpen(false); router.refresh(); } })}>{pending ? "Adding" : "Add batch"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
        {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}
