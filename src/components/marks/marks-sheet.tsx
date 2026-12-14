"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, BtnRow, Card, Info, Note, Select } from "@/ui/parts";
import { Icon } from "@/components/console/icons";
import { downloadXlsx } from "@/lib/xlsx";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { parseCsv } from "@/app/dashboard/students/manage/rules";
import { marksSheet, importMarksSheet, type SheetProblem } from "@/app/dashboard/marks/sheet-actions";

// Marks for a whole section and term in one Excel sheet: download, fill in, upload.
// Colleges and universities say semester, not term (tester issue 16): term 1 = the odd semester, term 2 = the even one.
export function MarksSheet({ sectionId, sectionLabel, yearId, higherEd = false }: { sectionId: number; sectionLabel: string; yearId: number; higherEd?: boolean }) {
  const word = higherEd ? "semester" : "term";
  const choices: [number, string][] = higherEd ? [[1, "Odd semester"], [2, "Even semester"]] : [1, 2, 3, 4].map((n) => [n, `Term ${n}`]);
  const [term, setTerm] = useState(1);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [problems, setProblems] = useState<SheetProblem[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Card title="Excel sheet" meta={higherEd ? "All courses" : "All subjects"} className="w-full"
      right={<Info text={`Whole section, one ${word}, all ${higherEd ? "courses" : "subjects"}. Each cell: a number, AB or EX. Empty cells stay as they are.`} />}>
      <div className="flex flex-col gap-4">
        <Select className="w-36" aria-label={`${higherEd ? "Semester" : "Term"} for the Excel sheet`} value={term} onChange={(e) => setTerm(Number(e.target.value))}>
          {choices.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
        </Select>
        <BtnRow align="start">
          <Btn icon="download" disabled={pending} onClick={() => start(async () => {
            setMsg(null); setProblems([]);
            const r = await marksSheet({ sectionId, yearId, term });
            if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
            downloadXlsx(`Marks ${sectionLabel} ${higherEd ? (term === 1 ? "odd semester" : "even semester") : `term ${term}`}`, r.headers, r.rows, "Marks");
          })}>Download</Btn>
          <label className={`ct-btn cursor-pointer focus-within:outline-2 focus-within:outline-[var(--ct-link)] ${pending ? "opacity-50" : ""}`}>
            <Icon name="new" size={16} />Upload
            <input type="file" className="sr-only" aria-label="Filled marks sheet" accept=".xlsx,.csv" disabled={pending} onChange={(e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              start(async () => {
                setMsg(null); setProblems([]);
                let rows: string[][];
                try { rows = await readSpreadsheet(f, parseCsv); } catch (err) { setMsg({ ok: false, text: err instanceof SpreadsheetError ? err.message : "Could not read the file." }); return; }
                const r = await importMarksSheet({ sectionId, yearId, term, rows });
                if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
                if (r.problems.length) { setProblems(r.problems); setMsg({ ok: false, text: `Nothing saved. Fix ${r.problems.length} cells.` }); return; }
                setMsg({ ok: r.refused.length === 0, text: `${r.saved} marks saved.${r.refused.length ? ` Not saved: ${r.refused.join("; ")}.` : ""}` });
                router.refresh();
              });
            }} />
          </label>
        </BtnRow>
        {msg && <Note ok={msg.ok}>{msg.text}</Note>}
        {problems.length > 0 && (
          <ul className="max-h-48 overflow-auto text-[12px]">
            {problems.map((p, i) => <li key={i} className="border-b border-[var(--ct-line)] py-1.5 last:border-b-0">Row {p.row}, {p.column}: {p.problem}</li>)}
          </ul>
        )}
      </div>
    </Card>
  );
}
