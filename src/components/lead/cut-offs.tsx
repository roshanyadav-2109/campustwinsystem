"use client";
// Relative grading (1083): for one course of the semester, how the class did and from which mark each grade starts. The limits
// proposed are half a standard deviation apart around the average; the Controller of Examinations changes them and fixes them.
import { useEffect, useState } from "react";
import { cutCourses, cutMarks, fixCuts, type CutCourse, type CutMarks } from "@/app/dashboard/results/actions";
import { State, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note } from "@/ui/parts";
import { Columns } from "@/ui/charts";

const r1 = (v: number) => Math.round(v * 10) / 10;
export const spread = (p: number[]) => { const mean = p.reduce((a, b) => a + b, 0) / (p.length || 1); return { mean, sd: Math.sqrt(p.reduce((a, b) => a + (b - mean) ** 2, 0) / (p.length || 1)) }; };
/** one lower limit per passing grade, highest grade first; the last is the pass mark, and every grade starts above the one below it */
export function propose(p: number[], n: number, pass: number): number[] {
  const { mean, sd } = spread(p), out = Array.from({ length: n }, (_, i) => r1(mean + ((n - 1) / 2 - i) * 0.5 * sd));
  out[n - 1] = pass;
  for (let i = n - 2; i >= 0; i--) out[i] = Math.max(out[i], r1(out[i + 1] + 0.5));
  if (out[0] > 100) for (let i = 0; i < n - 1; i++) out[i] = r1(pass + ((100 - pass) * (n - 1 - i)) / n);
  return out;
}

export function CutOffs({ semesterId }: { semesterId: number }) {
  const { problem, setProblem, pending, run } = useAct();
  const [rows, setRows] = useState<CutCourse[] | null>(null);
  const [now, setNow] = useState<CutCourse | null>(null);
  const [marks, setMarks] = useState<CutMarks | null>(null);
  const [mins, setMins] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [again, setAgain] = useState(0);
  useEffect(() => { let on = true; cutCourses(semesterId).then((r) => { if (!on) return; if (r.ok) setRows(r.rows); else setProblem(r.error); }); return () => { on = false; }; }, [semesterId, again, setProblem]);

  const pick = async (c: CutCourse) => {
    setNow(c); setMarks(null); setReason(""); setProblem(null);
    const r = await cutMarks(semesterId, c.course_id, c.scheme_id);
    if (!r.ok) return setProblem(r.error);
    setMarks(r.marks);
    setMins((c.cuts?.length === r.marks.grades.length ? c.cuts.map((x) => Number(x.min)) : propose(r.marks.percents, r.marks.grades.length, Number(r.marks.pass))).map(String));
  };

  if (!now) return (
    <div className="space-y-3">
      {problem && <Note ok={false}>{problem}</Note>}
      {!rows && !problem && <p>Opening</p>}
      {rows && !rows.length && <p>No course of this semester is graded by the spread of the class.</p>}
      {rows?.map((c) => (
        <button key={`${c.course_id}-${c.scheme_id}`} type="button" onClick={() => pick(c)} className="flex w-full items-center justify-between gap-4 rounded-[8px] bg-panel px-5 py-4 text-left hover:bg-[var(--k-hover,#ededed)]">
          <span><span className="block font-semibold">{c.name}</span><span className="block">{c.code}, {c.students} students</span></span>
          <State kind={c.fixed_at ? "ok" : "word"} word={c.fixed_at ? "Fixed" : "To fix"} />
        </button>
      ))}
    </div>
  );

  const p = marks?.percents.map(Number) ?? [], v = mins.map(Number), { mean, sd } = spread(p);
  const count = (i: number) => p.filter((x) => x >= v[i] && (i === 0 || x < v[i - 1])).length;
  const low = Math.floor(Math.min(...(p.length ? p : [0])) / 5) * 5;
  const bands = Array.from({ length: Math.max(1, Math.ceil((100 - low) / 5)) }, (_, i) => low + i * 5);
  const wrong = mins.some((m) => !m.trim() || !Number.isFinite(Number(m)) || Number(m) > 100) || v.some((x, i) => i > 0 && x >= v[i - 1]);
  return (
    <div className="space-y-6">
      <div><Btn icon="arrow-left" onClick={() => { setNow(null); setProblem(null); }}>All courses</Btn></div>
      <div><h3 className="font-semibold">{now.name}</h3><p>{now.code}, {now.scheme}</p></div>
      {!marks && !problem && <p>Reading the marks</p>}
      {marks && marks.missing > 0 && <Note ok={false}>{`Marks are missing for ${marks.missing} students. The cut-offs can be fixed once they are in.`}</Note>}
      {marks && !marks.missing && !p.length && <p>Nobody passed this course, so there is nothing to grade.</p>}
      {marks && p.length > 0 && <>
        <Columns label="Students by total marks" items={bands.map((b) => ({ key: String(b), label: `${b}`, value: p.filter((x) => x >= b && (x < b + 5 || (b + 5 >= 100 && x >= 100))).length }))} values height={150} />
        <p>{p.length} passed with an average of {r1(mean)}%, and most are within {r1(sd)} of it. {marks.failed ? `${marks.failed} did not pass.` : ""}</p>
        {p.length < 30 && <p>With fewer than 30 students the spread says little, so look at each limit yourself.</p>}
        <table className="w-full text-left">
          <thead><tr><th>Grade</th><th className="w-32">From, %</th><th className="w-24">Students</th></tr></thead>
          <tbody>{marks.grades.map((g, i) => (
            <tr key={g.grade}><td>{g.grade}</td>
              <td>{i === marks.grades.length - 1 ? <span className="pl-3">{Number(marks.pass)}</span> : <Input inputMode="decimal" className="w-24!" aria-label={`${g.grade} starts from`} value={mins[i] ?? ""} onChange={(e) => setMins(mins.map((m, k) => (k === i ? e.target.value : m)))} />}</td>
              <td className="tabular-nums">{wrong ? "" : count(i)}</td></tr>
          ))}</tbody>
        </table>
        {wrong && <Note ok={false}>Each grade must start above the one below it, and not above 100.</Note>}
        {now.published > 0 && <Fld label="Reason" htmlFor="co-why" hint="Results of this course are published. They change only when you revise them."><Input required id="co-why" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>}
      </>}
      {problem && <Note ok={false}>{problem}</Note>}
      {marks && p.length > 0 && !marks.missing && <div className="flex flex-wrap gap-2">
        <Btn kind="primary" disabled={pending || wrong || (now.published > 0 && !reason.trim())} onClick={() => run(() => fixCuts(semesterId, now.course_id, now.scheme_id, v, reason), () => { setNow(null); setRows(null); setAgain(again + 1); })}>{pending ? "Working" : "Fix these cut-offs"}</Btn>
        <Btn disabled={pending} onClick={() => setMins(propose(p, marks.grades.length, Number(marks.pass)).map(String))}>Propose again</Btn>
      </div>}
    </div>
  );
}
