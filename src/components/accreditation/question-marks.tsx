"use client";
import { StudentName } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { loadSheet, saveParts, savePartMarks, type Sheet } from "@/app/dashboard/accreditation/obe-actions";
import { type Msg, Said, useRun, parseCsv } from "@/components/accreditation/obe-ui";
import { PanelButton, useClosePanel } from "@/components/student/record-list";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, BtnRow, Empty, Filter, FilterBar, Fld, IconBtn, Input, Note, Select, Textarea } from "@/ui/parts";

type Test = { id: number; name: string; max_marks: number; section: string };
type PartDraft = { id?: number; label: string; max_marks: string; co_id: string };

// Question-wise marks (0490): split a test into its questions, map each to a CO, and enter (or paste) each
// student's marks per question. Where a student has question marks they decide the CO attainment for that
// test; otherwise the test-level CO tag counts. The test total in Marks is not changed here.
export function QuestionMarks({ tests, picker }: { tests: Test[]; picker: React.ReactNode }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [testId, setTestId] = useState<number>(tests[0]?.id ?? 0);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [grid, setGrid] = useState<Record<string, string>>({});
  const load = async (id = testId) => {
    if (!id) return;
    const r = await loadSheet(id);
    if (!r.ok) { setSheet(null); setMsg({ ok: false, text: r.error }); return; }
    setSheet(r.data);
    setGrid(Object.fromEntries(r.data.students.flatMap((s) => Object.entries(s.parts).map(([pid, m]) => [`${s.id}:${pid}`, String(m)]))));
  };
  const { pending, start, run } = useRun(() => load(), setMsg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { start(() => load(testId)); }, [testId]);
  if (!tests.length) return <><FilterBar label="Question marks">{picker}</FilterBar><Empty art="no-exams" icon="exams" title="No tests for this course this year yet" /></>;
  const saved = sheet?.parts ?? [], edit = !!sheet?.can_edit;
  const coOf = (id: number | null) => sheet?.cos.find((c) => c.id === id)?.code ?? "";
  const saveMarks = () => {
    if (!sheet) return;
    const rows: { part_id: number; student_id: number; marks: number | null }[] = [];
    for (const s of sheet.students) for (const p of saved) {
      const v = grid[`${s.id}:${p.id}`] ?? "", now = v.trim() === "" ? null : Number(v);
      if (now != null && (!Number.isFinite(now) || now < 0)) { setMsg({ ok: false, text: `${s.name}, ${p.label}: not a number` }); return; }
      if ((s.parts[String(p.id)] ?? null) !== now) rows.push({ part_id: p.id, student_id: s.id, marks: now });
    }
    if (!rows.length) { setMsg({ ok: true, text: "Nothing changed." }); return; }
    run(savePartMarks(rows), `Saved ${rows.length} mark${rows.length > 1 ? "s" : ""}.`);
  };
  // paste: first column admission no or roll no, then one column per question in order
  const paste = (text: string) => {
    if (!sheet) return;
    let n = 0; const g = { ...grid }, miss: string[] = [];
    for (const r of parseCsv(text)) {
      const key = r[0]?.toLowerCase(), st = sheet.students.find((s) => s.no?.toLowerCase() === key || String(s.roll ?? "") === key);
      if (!st) { if (key && !/^(adm|roll|no)/i.test(key)) miss.push(r[0]); continue; }
      saved.forEach((p, i) => { const v = r[i + 1]; if (v !== undefined && v !== "") { g[`${st.id}:${p.id}`] = v; n++; } });
    }
    setGrid(g);
    setMsg({ ok: miss.length === 0, text: `Filled ${n} marks.${miss.length ? ` Not in this section: ${miss.slice(0, 5).join(", ")}${miss.length > 5 ? " and more" : ""}.` : ""} Check, then save.` });
  };
  const questions = (first: boolean) => sheet && <PanelButton key={`${testId}-${saved.length}`} kind={first ? "primary" : "secondary"} label={first ? "Split into questions" : "Questions"} title={`Questions of ${sheet.name}`}><Questions sheet={sheet} busy={pending} problem={msg && !msg.ok ? msg.text : null} save={(parts, after) => run((async () => { const r = await saveParts(testId, parts); if (r.ok) after(); return r; })(), "Questions saved.")} /></PanelButton>;
  return (
    <>
      <FilterBar label="Question marks" right={saved.length > 0 && <BtnRow>{questions(false)}{edit && <PanelButton kind="secondary" label="Paste marks" title="Paste from a spreadsheet"><Paste parts={saved.map((p) => p.label)} onFill={paste} /></PanelButton>}{edit && <Btn kind="primary" disabled={pending} onClick={saveMarks}>{pending ? "Saving" : "Save marks"}</Btn>}</BtnRow>}>
        {picker}<Filter label="Test" value={String(testId)} onChange={(v) => { setMsg(null); setTestId(Number(v)); }} options={tests.map((t) => ({ value: String(t.id), label: `${t.name} ${t.section}` }))} />
      </FilterBar>
      <Said msg={msg} onClose={() => setMsg(null)} />
      {!sheet ? pending && <p role="status">Opening the test</p> : saved.length === 0 ? <Empty icon="exams" title="Not split into questions yet" line="Give each question its marks and its course outcome, then enter marks question by question." action={edit ? questions(true) : undefined} /> : (
        <div className="overflow-x-auto"><table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th className="w-px">Roll</th><th>Student</th>{saved.map((p) => <th key={p.id} className="text-center">{p.label}<span className="block font-normal">{p.max_marks}{p.co_id ? ` ${coOf(p.co_id)}` : ""}</span></th>)}<th className="text-right">Sum</th><th className="text-right">In Marks</th></tr></thead>
          <tbody>{sheet.students.map((s) => {
            const has = saved.some((p) => (grid[`${s.id}:${p.id}`] ?? "") !== ""), sum = saved.reduce((a, p) => a + (Number(grid[`${s.id}:${p.id}`]) || 0), 0);
            const off = has && s.total != null && Math.abs(sum - Number(s.total)) > 0.01;
            return <tr key={s.id}><td className="tabular-nums">{s.roll ?? ""}</td><td><StudentName id={s.id} name={s.name} /></td>
              {saved.map((p) => <td key={p.id} className="text-center"><Input aria-label={`${s.name} ${p.label}`} inputMode="decimal" className="w-16! text-right" disabled={!edit || s.absent || s.exempt} value={grid[`${s.id}:${p.id}`] ?? ""} onChange={(e) => setGrid({ ...grid, [`${s.id}:${p.id}`]: e.target.value })} /></td>)}
              <td className={`text-right tabular-nums ${off ? "text-down" : ""}`} title={off ? "Differs from the total entered in Marks" : undefined}>{has ? sum : ""}</td><td className="text-right tabular-nums">{s.exempt ? "Exempt" : s.absent ? "Absent" : s.total ?? ""}</td></tr>;
          })}</tbody></table></div>
      )}
    </>
  );
}

function Questions({ sheet, busy, problem, save }: { sheet: Sheet; busy: boolean; problem: string | null; save: (parts: { id?: number; label: string; max_marks: number; co_id: number | null }[], after: () => void) => void }) {
  const [parts, setParts] = useState<PartDraft[]>(() => (sheet.parts.length ? sheet.parts.map((p) => ({ id: p.id, label: p.label, max_marks: String(p.max_marks), co_id: p.co_id ? String(p.co_id) : "" })) : [{ label: "Q1", max_marks: "", co_id: "" }]));
  const close = useClosePanel();
  const put = (i: number, p: Partial<PartDraft>) => setParts(parts.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const sum = parts.reduce((a, p) => a + (Number(p.max_marks) || 0), 0), edit = sheet.can_edit;
  return (
    <div className="space-y-5">
      <p>With choices (any 5 of 7) list every question: together they may be more than {sheet.max_marks}, not less.</p>
      <table className="w-full"><thead><tr className="text-left"><th className="pb-1 font-semibold">Question</th><th className="pb-1 font-semibold">Marks</th><th className="pb-1 font-semibold">CO</th><th><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>{parts.map((p, i) => <tr key={p.id ?? `n${i}`}>
          <td className="py-1 pr-2"><Input aria-label={`Question ${i + 1}`} maxLength={80} disabled={!edit} value={p.label} onChange={(e) => put(i, { label: e.target.value })} /></td>
          <td className="w-20 py-1 pr-2"><Input aria-label={`Marks of question ${i + 1}`} type="number" min={0} step="0.5" disabled={!edit} value={p.max_marks} onChange={(e) => put(i, { max_marks: e.target.value })} /></td>
          <td className="w-28 py-1 pr-2"><Select aria-label={`Course outcome of question ${i + 1}`} disabled={!edit} value={p.co_id} onChange={(e) => put(i, { co_id: e.target.value })}><option value="">None</option>{sheet.cos.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</Select></td>
          <td className="w-9 py-1">{edit && <IconBtn icon="x" label={`Remove ${p.label || "question"}`} onClick={() => setParts(parts.filter((_, j) => j !== i))} />}</td></tr>)}</tbody></table>
      {edit && <>
        <Btn icon="new" onClick={() => setParts([...parts, { label: `Q${parts.length + 1}`, max_marks: "", co_id: "" }])}>Add a question</Btn>
        <p>Together <span className={sum < sheet.max_marks && parts.length ? "text-down" : ""}>{sum}</span>/{sheet.max_marks}</p>
        {sheet.parts.length > 0 && <p>Removing a saved question also removes the marks entered for it.</p>}
        {problem && <Note ok={false}>{problem}</Note>}
        <Btn kind="primary" disabled={busy} onClick={() => { save(parts.filter((p) => p.label.trim()).map((p) => ({ id: p.id, label: p.label.trim(), max_marks: Number(p.max_marks), co_id: p.co_id ? Number(p.co_id) : null })), close); }}>Save questions</Btn>
      </>}
    </div>
  );
}
function Paste({ parts, onFill }: { parts: string[]; onFill: (text: string) => void }) {
  const [text, setText] = useState("");
  const close = useClosePanel();
  return (
    <div className="space-y-5">
      <p>Copy the rows from Excel or Sheets: admission number or roll number first, then {parts.join(", ")} in this order.</p>
      <Fld label="Rows" htmlFor="qm-p"><Textarea id="qm-p" rows={8} placeholder={"ADM001\t5\t3\t4"} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <p>Nothing is saved until you press Save marks.</p>
      <Btn kind="primary" disabled={!text.trim()} onClick={() => { onFill(text); close(); }}>Fill the marks</Btn>
    </div>
  );
}
