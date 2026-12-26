"use client";
// Graduation for the Registrar, the exam cell and the head: degree audit, clearance, convocation, and the rules behind them.
// Every tab puts its own buttons in the one title row (head). Departments that only mark clearance see that tab and the no dues requests.
import { useState } from "react";
import { AuditDesk } from "@/components/graduation/audit-desk";
import { NoDuesPanel } from "@/components/graduation/no-dues-panel";
import { ClearancePanel } from "@/components/graduation/clearance-panel";
import { ConvocationPanel, type Convocation } from "@/components/graduation/convocation-panel";
import { RulesPanel } from "@/components/graduation/rules-panel";
import { EntryPanel } from "@/components/graduation/entry-panel";
import { NepPanel } from "@/components/graduation/nep-panel";
import type { Head } from "@/components/graduation/frame";
import { useAct } from "@/components/exams/desk-parts";
import { createBatch } from "@/app/dashboard/graduation/actions";
import { Btn, Empty, Filter, Fld, Input, PageHead, Select } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";

export type Batch = { id: number; name: string; programme_id: number; programme: string; class_name: string; year: string };
export type Opt = { id: number; label: string };
export type ClassOpt = { id: number; label: string; programme_id: number };

const TABS = [["audit", "Degree audit"], ["clearance", "Clearance"], ["nodues", "No dues requests"], ["convocation", "Convocation"], ["rules", "Rules"], ["entry", "Lateral entry"], ["nep", "NEP options"]] as const;
type Tab = (typeof TABS)[number][0];

export function StaffGraduation(props: {
  admin: boolean; reader: boolean; /** marks at least one department here */ marks: boolean; batches: Batch[]; programmes: Opt[]; classes: ClassOpt[]; years: Opt[]; currentYear: number | null;
  courses: Opt[]; convocations: Convocation[]; initialTab?: string; initialBatch?: number;
}) {
  const { admin, reader, batches, programmes, courses, years } = props;
  const visible = reader ? TABS.filter(([k]) => (k !== "rules" && k !== "entry") || admin) : TABS.filter(([k]) => k === "clearance" || k === "nodues");
  const [tab, setTab] = useState<Tab>(visible.find(([k]) => k === props.initialTab)?.[0] ?? visible[0][0]);
  const [batchId, setBatchId] = useState<number | null>(batches.find((b) => b.id === props.initialBatch)?.id ?? batches[0]?.id ?? null);
  const [adding, setAdding] = useState(false);
  const batch = batches.find((b) => b.id === batchId) ?? batches[0] ?? null;

  const head: Head = (buttons) => (
    <>
      <PageHead title="Graduation">{buttons}</PageHead>
      {visible.length > 1 && <div role="tablist" aria-label="Graduation" className="ct-tabs mb-5 overflow-x-auto">{visible.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="ct-tab shrink-0 whitespace-nowrap" onClick={() => setTab(k)}>{label}</button>)}</div>}
    </>
  );
  const picker = batch && <Filter label="Batch" value={String(batch.id)} changed={batch.id !== batches[0].id} onChange={(v) => setBatchId(Number(v))} options={batches.map((b) => ({ value: String(b.id), label: `${b.name} (${b.programme}, ${b.class_name}, ${b.year})` }))} />;
  const add = admin && <Btn kind="primary" icon="plus" onClick={() => setAdding(true)}>Add a batch</Btn>;
  return (
    <div>
      {tab === "audit" && (batch ? <AuditDesk key={batch.id} batch={batch} admin={admin} head={head} picker={picker} addBatch={add} adding={adding} onPanel={() => setAdding(false)} onRules={() => setTab("rules")} />
        : <>{head(add)}<Empty icon="students" title="No batches yet" line="A batch is the final-year class of a programme in a year." /></>)}
      {tab === "clearance" && (batch ? <ClearancePanel key={batch.id} batch={batch} admin={admin} head={head} picker={picker} /> : <>{head()}<Empty icon="students" title="No batch to clear yet" line="The Registrar adds batches in Degree audit." /></>)}
      {tab === "nodues" && <NoDuesPanel admin={admin} marks={props.marks} head={head} />}
      {tab === "convocation" && <ConvocationPanel convocations={props.convocations} batches={batches} admin={admin} head={head} />}
      {tab === "rules" && admin && <RulesPanel programmes={programmes} courses={courses} head={head} />}
      {tab === "entry" && admin && <EntryPanel programmes={programmes} courses={courses} head={head} />}
      {tab === "nep" && <NepPanel admin={admin} programmes={programmes} courses={courses} years={years} head={head} />}
      <SidePanel open={adding && tab === "audit"} onClose={() => setAdding(false)} title="Add a batch"><NewBatch programmes={programmes} classes={props.classes} years={years} currentYear={props.currentYear} onDone={() => setAdding(false)} /></SidePanel>
    </div>
  );
}

function NewBatch({ programmes, classes, years, currentYear, onDone }: { programmes: Opt[]; classes: ClassOpt[]; years: Opt[]; currentYear: number | null; onDone: () => void }) {
  const last = (p: number) => classes.filter((c) => c.programme_id === p).at(-1)?.id ?? 0;
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const [cls, setCls] = useState<number>(last(programmes[0]?.id ?? 0));
  const [year, setYear] = useState<number>(currentYear ?? years[0]?.id ?? 0);
  const [name, setName] = useState("");
  const { pending, run, note } = useAct();
  const own = classes.filter((c) => c.programme_id === prog);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => createBatch({ programmeId: prog, classId: cls, yearId: year, name }), onDone); }}>
      <Fld label="Programme" htmlFor="nb-p"><Select id="nb-p" value={prog} onChange={(e) => { const p = Number(e.target.value); setProg(p); setCls(last(p)); }}>{programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></Fld>
      <Fld label="Final-year class" htmlFor="nb-c"><Select id="nb-c" value={cls} onChange={(e) => setCls(Number(e.target.value))}>{!own.length && <option value={0}>No class for this programme</option>}{own.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Fld>
      <Fld label="Year" htmlFor="nb-y"><Select id="nb-y" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select></Fld>
      <Fld label="Name" htmlFor="nb-n"><Input id="nb-n" required placeholder="2023-27 B.Tech CSE" value={name} onChange={(e) => setName(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending || !cls}>{pending ? "Adding…" : "Add batch"}</Btn>
      {note}
    </form>
  );
}
