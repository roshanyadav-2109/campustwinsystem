"use client";
import { useState } from "react";
import { campusSections, copyCatalogue, transferStudent, lookupStudent } from "@/app/dashboard/university/actions";
import { PickOne } from "@/components/lead/pick";
import { useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { Checkbox } from "@/ui/kit";

export type Campus = { id: number; name: string };
export type ExamRow = { campus_id: number; campus: string; exams_this_year: number; results_published: number; malpractice_open: number; scripts_pending: number; revaluations_open: number; supplementary_waiting: number };
export type TransferRow = { id: number; from_student?: number | null; to_student?: number | null; done_at: string; carried: number; not_carried: string | null; from_school: number; to_school: number; student_name: string | null; admission_no: string | null; cgpa_before: number | null; cgpa_after: number | null };

export const CampusSelect = ({ id, label, campuses, value, onChange }: { id: string; label: string; campuses: Campus[]; value: number; onChange: (v: number) => void }) => (
  <Fld label={label} htmlFor={id}><Select required id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Fld>
);

/** Move one student at once, without a campus asking for it: find them, then choose the section there. */
export function TransferStudent({ campuses }: { campuses: Campus[] }) {
  const [from, setFrom] = useState(campuses[0]?.id ?? 0);
  const [to, setTo] = useState(campuses[1]?.id ?? 0);
  const [adm, setAdm] = useState(""), [note, setNote] = useState(""), [who, setWho] = useState<string | null>(null);
  const [secs, setSecs] = useState<{ id: number; label: string }[] | null>(null);
  const [sec, setSec] = useState("");
  const [partial, setPartial] = useState(false);
  const { pending, run, make, problem, setProblem, said } = useAct();
  const find = () => make(async () => {
    setWho(null);
    const s = await lookupStudent(from, adm);
    if (!s) return "No such student at this campus";
    setWho(`${s.full_name}${s.class_label ? `, ${s.class_label}` : ""}${s.status !== "active" ? ` (${s.status})` : ""}`);
    if (from !== to) await sections(to);
  });
  const sections = async (id: number) => { const s = await campusSections(id); setSecs(s); setSec(String(s[0]?.id ?? "")); };
  return (
    <div className="space-y-6">
      <p>Grades and CGPA carry over where the new campus has the same course code and semester. Logins stay. Fees due must be cleared first.</p>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); find(); }}>
        <CampusSelect id="tr-f" label="From" campuses={campuses} value={from} onChange={(v) => { setFrom(v); setWho(null); }} />
        <Fld label="Admission number" htmlFor="tr-a"><span className="flex gap-2"><Input required id="tr-a" value={adm} onChange={(e) => { setAdm(e.target.value); setWho(null); setProblem(null); }} /><Btn type="submit" disabled={pending || !adm.trim()}>Find</Btn></span></Fld>
      </form>
      {who && <>
        <p className="font-semibold">{who}</p>
        <CampusSelect id="tr-t" label="To" campuses={campuses} value={to} onChange={(v) => { setTo(v); setSecs(null); setSec(""); if (v !== from) make(() => sections(v)); }} />
        {from === to ? <p>Choose another campus.</p> : secs && (secs.length ? <PickOne label="Section" placeholder="Class or section" options={secs.map((s) => ({ value: String(s.id), label: s.label }))} value={sec} onChange={setSec} /> : <p>That campus has no sections yet.</p>)}
        <Fld label="Reason" htmlFor="tr-r"><Input id="tr-r" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
        <Checkbox label="Transfer even if some results cannot be carried" help="The CGPA will change" checked={partial} onChange={(e) => setPartial(e.target.checked)} />
      </>}
      {problem ? <Note ok={false}>{problem}</Note> : said && <Note ok>{said.text}</Note>}
      {who && <Btn kind="primary" disabled={pending || !sec || from === to} onClick={() => run(() => transferStudent(from, adm, to, Number(sec), note, partial), () => { setAdm(""); setNote(""); setWho(null); setPartial(false); })}>{pending ? "Working" : "Transfer"}</Btn>}
    </div>
  );
}

/** The departments, courses and programmes one campus has and another lacks. */
export function CopyCatalogue({ campuses }: { campuses: Campus[] }) {
  const [from, setFrom] = useState(campuses[0]?.id ?? 0);
  const [to, setTo] = useState(campuses[1]?.id ?? 0);
  const [upd, setUpd] = useState(false);
  const { pending, run, problem, said } = useAct();
  return (
    <div className="space-y-5">
      <p>Copies the departments, courses and programmes the other campus does not have, matched by code. Nothing already there is changed.</p>
      <CampusSelect id="cc-f" label="From" campuses={campuses} value={from} onChange={setFrom} /><CampusSelect id="cc-t" label="To" campuses={campuses} value={to} onChange={setTo} />
      <Checkbox label="Also update courses the campus already has" help="Names, hours and credits" checked={upd} onChange={(e) => setUpd(e.target.checked)} />
      {problem ? <Note ok={false}>{problem}</Note> : said && <Note ok>{said.text}</Note>}
      <Btn kind="primary" disabled={pending || from === to} onClick={() => run(() => copyCatalogue(from, to, upd))}>{pending ? "Copying" : "Copy"}</Btn>
    </div>
  );
}
