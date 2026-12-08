"use client";
import { useEffect, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { loadSheet, saveParts, savePartMarks, type Sheet } from "@/app/dashboard/accreditation/obe-actions";
import { type Msg, Note, useRun, parseCsv, th } from "@/components/accreditation/obe-ui";

type Test = { id: number; name: string; max_marks: number; section: string };
type PartDraft = { id?: number; label: string; max_marks: string; co_id: string };

// Question-wise marks (0490): split a test into its questions, map each to a CO, and enter (or paste) each
// student's marks per question. Where a student has question marks they decide the CO attainment for that
// test; otherwise the test-level CO tag counts. The test total in Marks is not changed here.
export function QuestionMarks({ tests }: { tests: Test[] }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [testId, setTestId] = useState<number>(tests[0]?.id ?? 0);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [parts, setParts] = useState<PartDraft[]>([]);
  const [grid, setGrid] = useState<Record<string, string>>({});
  const [paste, setPaste] = useState("");
  const load = async (id = testId) => {
    if (!id) return;
    const r = await loadSheet(id);
    if (!r.ok) { setSheet(null); setMsg({ ok: false, text: r.error }); return; }
    setSheet(r.data);
    setParts(r.data.parts.map((p) => ({ id: p.id, label: p.label, max_marks: String(p.max_marks), co_id: p.co_id ? String(p.co_id) : "" })));
    const g: Record<string, string> = {};
    for (const s of r.data.students) for (const [pid, m] of Object.entries(s.parts)) g[`${s.id}:${pid}`] = String(m);
    setGrid(g);
  };
  const { pending, start, run } = useRun(() => load(), setMsg);
  useEffect(() => { start(() => load(testId)); }, [testId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tests.length) return <p className="text-[13px] text-ink-500">No tests for this course this year yet.</p>;
  const partSum = parts.reduce((a, p) => a + (Number(p.max_marks) || 0), 0);
  const saved = sheet?.parts ?? [];
  const savePartsNow = () => run(saveParts(testId, parts.filter((p) => p.label.trim()).map((p) => ({ id: p.id, label: p.label.trim(), max_marks: Number(p.max_marks), co_id: p.co_id ? Number(p.co_id) : null }))), "Questions saved.");
  const saveMarks = () => {
    if (!sheet) return;
    const rows: { part_id: number; student_id: number; marks: number | null }[] = [];
    for (const s of sheet.students) for (const p of saved) {
      const v = grid[`${s.id}:${p.id}`] ?? "";
      const before = s.parts[String(p.id)];
      const now = v.trim() === "" ? null : Number(v);
      if (now != null && (!Number.isFinite(now) || now < 0)) { setMsg({ ok: false, text: `${s.name}, ${p.label}: not a number` }); return; }
      if ((before ?? null) !== now) rows.push({ part_id: p.id, student_id: s.id, marks: now });
    }
    if (!rows.length) { setMsg({ ok: true, text: "Nothing changed." }); return; }
    run(savePartMarks(rows), `Saved ${rows.length} mark${rows.length > 1 ? "s" : ""}.`);
  };
  // paste: first column admission no or roll no, then one column per question in order
  const applyPaste = () => {
    if (!sheet) return;
    const rows = parseCsv(paste); let n = 0; const g = { ...grid }; const miss: string[] = [];
    for (const r of rows) {
      const key = r[0]?.toLowerCase();
      const st = sheet.students.find((s) => s.no?.toLowerCase() === key || String(s.roll ?? "") === key);
      if (!st) { if (key && !/^(adm|roll|no)/i.test(key)) miss.push(r[0]); continue; }
      saved.forEach((p, i) => { const v = r[i + 1]; if (v !== undefined && v !== "") { g[`${st.id}:${p.id}`] = v; n++; } });
    }
    setGrid(g);
    setMsg({ ok: miss.length === 0, text: `Filled ${n} marks.${miss.length ? ` Not in this section: ${miss.slice(0, 5).join(", ")}${miss.length > 5 ? "…" : ""}.` : ""} Check, then Save marks.` });
  };

  return (
    <div className="space-y-4">
      <label className="block max-w-md text-[13px]">Test
        <Select className="mt-1" value={testId} onChange={(e) => { setMsg(null); setTestId(Number(e.target.value)); }}>
          {tests.map((t) => <option key={t.id} value={t.id}>{t.name} {t.section} (out of {t.max_marks})</option>)}
        </Select>
      </label>
      <Note msg={msg} />
      {sheet && <>
        <Card>
          <CardHeader title={`Questions of ${sheet.name}`} action={sheet.can_edit && <Button size="sm" disabled={pending} onClick={savePartsNow}>Save questions</Button>} />
          <CardBody className="space-y-2 text-[13px]">
            <p className="text-ink-500">One row per question or part (Q1, Q2a, Q2b...), its maximum and the CO it tests. With choices (any 5 of 7) list every question; the total may exceed {sheet.max_marks} but not fall short.</p>
            <table className="w-full max-w-xl"><thead><tr className="text-ink-500"><th className={th}>Question</th><th className={th}>Max</th><th className={th}>CO</th><th /></tr></thead>
              <tbody>{parts.map((p, i) => <tr key={p.id ?? `n${i}`} className="border-t border-hair">
                <td className="py-1 pr-2"><Input aria-label="Question label" value={p.label} maxLength={80} disabled={!sheet.can_edit} onChange={(e) => setParts(parts.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} /></td>
                <td className="w-24 py-1 pr-2"><Input aria-label="Maximum marks" type="number" min={0} step="0.5" value={p.max_marks} disabled={!sheet.can_edit} onChange={(e) => setParts(parts.map((x, j) => j === i ? { ...x, max_marks: e.target.value } : x))} /></td>
                <td className="w-32 py-1 pr-2"><Select aria-label="Course outcome" value={p.co_id} disabled={!sheet.can_edit} onChange={(e) => setParts(parts.map((x, j) => j === i ? { ...x, co_id: e.target.value } : x))}>
                  <option value="">-</option>{sheet.cos.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</Select></td>
                <td className="py-1 text-right">{sheet.can_edit && <button type="button" className="text-[12px] text-down hover:underline" onClick={() => setParts(parts.filter((_, j) => j !== i))}>Remove</button>}</td>
              </tr>)}</tbody></table>
            {sheet.can_edit && <div className="flex items-center gap-3">
              <Button size="sm" variant="subtle" onClick={() => setParts([...parts, { label: `Q${parts.length + 1}`, max_marks: "", co_id: "" }])}>Add question</Button>
              <span className={`tabular ${partSum < sheet.max_marks && parts.length ? "text-down" : "text-ink-500"}`}>Questions add up to {partSum} of {sheet.max_marks}</span>
            </div>}
            {sheet.can_edit && saved.length > 0 && <p className="text-ink-500">Removing a saved question also removes the marks entered for it.</p>}
          </CardBody>
        </Card>

        {saved.length > 0 && <Card>
          <CardHeader title="Marks per question" action={sheet.can_edit && <Button size="sm" disabled={pending} onClick={saveMarks}>Save marks</Button>} />
          <CardBody className="space-y-3 text-[13px]">
            {sheet.can_edit && <details><summary className="cursor-pointer text-[#2a5ee0]">Paste from a spreadsheet</summary>
              <div className="mt-2 space-y-2">
                <p className="text-ink-500">Copy the rows from Excel or Sheets: admission number (or roll number) first, then one column per question in the order above ({saved.map((p) => p.label).join(", ")}).</p>
                <Textarea required rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"ADM001\t5\t3\t4"} />
                <Button size="sm" variant="subtle" onClick={applyPaste} disabled={!paste.trim()}>Fill the grid</Button>
              </div></details>}
            <div className="overflow-x-auto"><table className="w-full text-[12.5px]"><thead><tr className="text-ink-500"><th className={th}>Roll</th><th className={th}>Student</th><th className={`${th} text-right`}>Total entered</th>
              {saved.map((p) => <th key={p.id} className="px-1 py-1 text-center font-medium">{p.label}<br /><span className="font-normal">/{p.max_marks}{p.co_id ? ` ${sheet.cos.find((c) => c.id === p.co_id)?.code ?? ""}` : ""}</span></th>)}
              <th className={`${th} text-right`}>Sum</th></tr></thead>
              <tbody>{sheet.students.map((s) => {
                const sum = saved.reduce((a, p) => a + (Number(grid[`${s.id}:${p.id}`]) || 0), 0);
                const has = saved.some((p) => (grid[`${s.id}:${p.id}`] ?? "") !== "");
                return <tr key={s.id} className="border-t border-hair">
                  <td className="py-1 pr-2 tabular">{s.roll ?? ""}</td><td className="py-1 pr-2">{s.name}</td>
                  <td className="tabular py-1 pr-2 text-right">{s.exempt ? "exempt" : s.absent ? "absent" : s.total ?? "-"}</td>
                  {saved.map((p) => <td key={p.id} className="px-1 py-0.5"><input aria-label={`${s.name} ${p.label}`} inputMode="decimal" disabled={!sheet.can_edit || s.absent || s.exempt}
                    className="w-14 rounded-sm border border-hair bg-transparent px-1 py-0.5 text-right tabular" value={grid[`${s.id}:${p.id}`] ?? ""}
                    onChange={(e) => setGrid({ ...grid, [`${s.id}:${p.id}`]: e.target.value })} /></td>)}
                  <td className={`tabular py-1 text-right ${has && s.total != null && Math.abs(sum - Number(s.total)) > 0.01 ? "text-down" : ""}`}
                    title={has && s.total != null && Math.abs(sum - Number(s.total)) > 0.01 ? "Differs from the total entered in Marks" : undefined}>{has ? sum : ""}</td>
                </tr>;
              })}</tbody></table></div>
            <p className="text-ink-500">Absent students count 0 on every question. A sum shown in red differs from the total entered in Marks; the total is not changed here.</p>
          </CardBody>
        </Card>}
      </>}
    </div>
  );
}
