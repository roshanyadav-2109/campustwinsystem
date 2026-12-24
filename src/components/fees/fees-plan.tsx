"use client";
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { useInst } from "@/i18n/provider";
import { higherWords } from "@/i18n/translate";
import { grantConcession, raiseInstalment, removeConcession } from "@/app/dashboard/fees/actions";
import { Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { Bar, Icon, StateButton } from "@/ui/kit";
import { Facts, None, Records } from "@/components/student/record-list";
import { fmtDay, type ConcessionType, type Instalment, type StudentConcession } from "@/components/fees/shared";
import { AskButton } from "@/components/student/ask-button";

type ClassOpt = { id: number; name: string };
type SectionOpt = { id: number; name: string; class_id: number };

// ---------------------------------------------------------------------------
// Raise an instalment (Fees > Raise fees): how far each one is, and its form in the side panel
// ---------------------------------------------------------------------------
export function InstalmentRaise({ instalments, classes, sections, enrolled, right }: { instalments: Instalment[]; classes: ClassOpt[]; sections: SectionOpt[]; enrolled: number; right?: React.ReactNode }) {
  return (
    <Records label="Instalments" title="Instalments" right={right}
      none={<>No instalments yet. <Link className="underline underline-offset-[3px]" href="/dashboard/settings/fees/instalments">Set up instalments</Link></>}
      columns={[{ label: "Instalment", width: "24%" }, { label: "Due" }, { label: "Share of the year", align: "right" }, { label: "Students billed", width: "30%" }, { label: "Left", align: "right" }]}
      rows={instalments.map((i) => ({
        id: i.id, name: i.name,
        cells: [i.name, fmtDay(i.due_date), `${i.share_pct}%`,
          <span key="b" className="flex items-center gap-3"><Bar pct={enrolled ? (i.raised / enrolled) * 100 : 0} label={`${i.raised} of ${enrolled} billed`} width={110} /><span className="tabular-nums">{i.raised ? `${i.raised} of ${enrolled}` : "Not raised"}</span></span>,
          Math.max(0, enrolled - i.raised) || ""],
        body: <RaiseOne ins={i} classes={classes} sections={sections} enrolled={enrolled} />,
      }))} />
  );
}

function RaiseOne({ ins, classes, sections, enrolled }: { ins: Instalment; classes: ClassOpt[]; sections: SectionOpt[]; enrolled: number }) {
  const inst = useInst();
  const uid = useId();
  const [classId, setClassId] = useState<number | "">("");
  const [sectionId, setSectionId] = useState<number | "">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const raise = () => {
    setMsg(null);
    start(async () => {
      const res = await raiseInstalment({ instalmentId: ins.id, classId: sectionId ? null : classId || null, sectionId: sectionId || null });
      setMsg(res.ok
        ? { ok: true, text: res.created ? `${res.created} ${res.created === 1 ? "bill" : "bills"} raised` : "Everyone there already has it" }
        : { ok: false, text: res.error });
    });
  };
  return (
    <>
      <Facts facts={[["Due", fmtDay(ins.due_date)], ["Share of the year", `${ins.share_pct}%`], ["Students billed", `${ins.raised} of ${enrolled}`]]} />
      <Fld label="Raise it for" htmlFor={`${uid}-c`}>
        <Select id={`${uid}-c`} value={classId} onChange={(e) => { setClassId(Number(e.target.value) || ""); setSectionId(""); }}>
          <option value="">{higherWords("Whole school", inst)}</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Fld>
      {classId !== "" && <Fld label="Section" htmlFor={`${uid}-s`}>
        <Select id={`${uid}-s`} value={sectionId} onChange={(e) => setSectionId(Number(e.target.value) || "")}>
          <option value="">All sections</option>{sections.filter((s) => s.class_id === classId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Fld>}
      <p>Concessions come off. Students who already have it are skipped, so raise again after new admissions.</p>
      <StateButton type="button" state={pending ? "working" : "ready"} ready="Raise" working="Raising" done="Raised" onClick={raise} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </>
  );
}

// ---------------------------------------------------------------------------
// A student's concessions (Collect, new visual language)
// ---------------------------------------------------------------------------
export function StudentConcessions({ studentId, granted, types }: { studentId: number; granted: StudentConcession[]; types: ConcessionType[] }) {
  const uid = useId();
  const available = types.filter((t) => t.active && !granted.some((g) => g.typeId === t.id));
  const [typeId, setTypeId] = useState<number | "">(available[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true; pending?: boolean } | { ok: false; error: string }>, after?: () => void) => {
    setError(null); setInfo(null);
    start(async () => {
      const res = await fn();
      if (res.ok) { after?.(); setInfo(res.pending ? "Sent for approval" : "Saved"); } else setError(res.error);
    });
  };
  if (!types.length && !granted.length) return null;
  return (
    <div className="space-y-6">
      <p>For this year. Once approved a concession also lowers bills already raised. Anything paid above becomes credit.</p>
      {granted.length === 0 ? <None>None given</None> : (
        <ul className="space-y-2">{granted.map((g) => (
          <li key={g.id} className="flex items-start gap-3 rounded-[8px] bg-panel px-5 py-4">
            <div className="min-w-0 flex-1">
              <b className="block font-semibold">{g.name}</b>{g.detail}
              {(g.isAuto || g.note) && <span className="block">{g.isAuto ? "Younger sibling, given automatically" : g.note}</span>}
              {g.pending && <span className="kc-word mt-1"><Icon name="warning-circle" size={18} />Waiting for approval</span>}
            </div>
            <AskButton size={28} kind="danger" icon="trash" label="Remove" name={`Remove ${g.name}`} ask={`Remove ${g.name}?`} disabled={pending} act={() => removeConcession(g.id)} after={() => { setError(null); setInfo("Saved"); }} />
          </li>
        ))}</ul>
      )}
      {available.length > 0 && (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (typeId) run(() => grantConcession({ studentId, typeId, note }), () => setNote("")); }}>
          <Fld label="Give a concession" htmlFor={`${uid}-f7`}><Select required id={`${uid}-f7`} value={typeId} onChange={(e) => setTypeId(Number(e.target.value) || "")}>{available.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Fld>
          <Fld label="Reason" htmlFor={`${uid}-f8`} hint="Optional"><Input id={`${uid}-f8`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Fld>
          <Btn type="submit" kind="primary" disabled={pending || !typeId}>Give</Btn>
        </form>
      )}
      {info && <Note ok>{info}</Note>}
      {error && <Note ok={false}>{error}</Note>}
    </div>
  );
}
