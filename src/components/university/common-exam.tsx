"use client";
import { useEffect, useState } from "react";
import { campusExams, copyExam, resyncExam } from "@/app/dashboard/university/actions";
import { useAct } from "@/components/student/records";
import { Btn, Fld, Note, Select } from "@/ui/parts";
import { Choices } from "@/ui/kit";
import { CampusSelect, type Campus } from "./central-tools";

/** A common exam: one campus's timetable copied to the others (each campus checks and publishes its copy). */
export function CommonExam({ campuses }: { campuses: Campus[] }) {
  const [from, setFrom] = useState(campuses[0]?.id ?? 0);
  const [exams, setExams] = useState<{ id: number; name: string; papers: number }[] | null>(null);
  const [exam, setExam] = useState(0);
  const [to, setTo] = useState<string[]>([]);
  const { pending, run, problem, said } = useAct();
  useEffect(() => { let live = true; void campusExams(from).then((x) => { if (live) { setExams(x); setExam(x[0]?.id ?? 0); } }, () => { if (live) setExams([]); }); return () => { live = false; }; }, [from]);
  return (
    <div className="space-y-5">
      <p>Copies the timetable of one campus to the others. Each campus checks and publishes its own copy.</p>
      <CampusSelect id="ce-f" label="From" campuses={campuses} value={from} onChange={(v) => { setFrom(v); setExams(null); setExam(0); setTo((l) => l.filter((x) => x !== String(v))); }} />
      {!exams ? <p role="status">Opening its exams</p> : !exams.length ? <p>This campus has no exams.</p> : <>
        <Fld label="Exam" htmlFor="ce-x"><Select required id="ce-x" value={exam} onChange={(e) => setExam(Number(e.target.value))}>{exams.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.papers} papers)</option>)}</Select></Fld>
        <Fld label="To"><Choices many label="To" value={to} onChange={setTo} options={campuses.filter((c) => c.id !== from).map((c) => ({ value: String(c.id), label: c.name }))} /></Fld>
      </>}
      {problem ? <Note ok={false}>{problem}</Note> : said && <Note ok>{said.text}</Note>}
      <div className="flex flex-wrap gap-2"><Btn kind="primary" disabled={pending || !exam || !to.length} onClick={() => run(() => copyExam(exam, to.map(Number)))}>{pending ? "Working" : "Copy the timetable"}</Btn><Btn disabled={pending || !exam} onClick={() => run(() => resyncExam(exam))}>Send date changes to the copies</Btn></div>
    </div>
  );
}
