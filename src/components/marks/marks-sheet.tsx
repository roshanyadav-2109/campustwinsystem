"use client";
import { markTerms } from "@/lib/terms";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Fld, Note, Select } from "@/ui/parts";
import { SidePanel } from "@/ui/kit";
import { Icon } from "@/ui/icon";
import { downloadXlsx } from "@/lib/xlsx";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx-read";
import { parseCsv } from "@/app/dashboard/students/manage/rules";
import { marksSheet, importMarksSheet, type SheetProblem } from "@/app/dashboard/marks/sheet-actions";
import tb from "@/components/teacher/teacher.module.css";

// Marks for a whole section and term in one Excel sheet: download, fill in, upload.
// Colleges and universities say semester, not term (tester issue 16): term 1 = the odd semester, term 2 = the even one.
// sections: the classes to choose from (one on a marks sheet, the teacher's own on the list).
export function MarksSheet({ sections, sectionId: first, yearId, higherEd = false, terms = 2 }: { sections: { id: number; label: string }[]; sectionId: number; yearId: number; higherEd?: boolean; terms?: number }) {
  const choices: [number, string][] = higherEd ? markTerms(terms).map((name, i) => [i + 1, name]) : [1, 2, 3, 4].map((n) => [n, `Term ${n}`]);
  const [open, setOpen] = useState(false);
  const [sectionId, setSectionId] = useState(first);
  const sectionLabel = sections.find((s) => s.id === sectionId)?.label ?? "";
  const [term, setTerm] = useState(1);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [problems, setProblems] = useState<SheetProblem[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();
  const clear = () => { setMsg(null); setProblems([]); };
  return (
    <>
      <Btn icon="file-text" data-excel="" aria-expanded={open} onClick={() => { clear(); setSectionId(first); setOpen(true); }}>Excel sheet</Btn>
      <SidePanel open={open} onClose={() => setOpen(false)} title={`Excel sheet${sections.length === 1 ? `, ${sectionLabel}` : ""}`}>
        <div className="flex flex-col gap-6">
          {sections.length > 1 && (
            <Fld label="Class" htmlFor="sheet-class">
              <Select id="sheet-class" value={sectionId} onChange={(e) => { setSectionId(Number(e.target.value)); clear(); }}>
                {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select>
            </Fld>
          )}
          <Fld label={higherEd ? "Semester" : "Term"} htmlFor="sheet-term" hint={higherEd ? "All courses, all exams" : "All subjects, all exams"}>
            <Select id="sheet-term" value={term} onChange={(e) => { setTerm(Number(e.target.value)); clear(); }}>
              {choices.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
            </Select>
          </Fld>
          <div className="flex flex-wrap gap-2">
            <Btn icon="download" disabled={pending} onClick={() => start(async () => {
              setMsg(null); setProblems([]);
              const r = await marksSheet({ sectionId, yearId, term });
              if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
              downloadXlsx(`Marks ${sectionLabel} ${higherEd ? markTerms(terms)[term - 1]?.toLowerCase() : `term ${term}`}`, r.headers, r.rows, "Marks");
            })}>Download</Btn>
            <label className={`ct-btn cursor-pointer focus-within:outline-2 focus-within:outline-[var(--ct-ink)] ${pending ? "opacity-50" : ""}`}>
              <Icon name="upload-simple" size={18} />{pending ? "Working" : "Upload"}
              <input type="file" className="sr-only" aria-label="Filled marks sheet" accept=".xlsx,.csv" disabled={pending} onChange={(e) => {
                const f = e.target.files?.[0]; e.target.value = "";
                if (!f) return;
                start(async () => {
                  setMsg(null); setProblems([]);
                  let rows: string[][];
                  try { rows = await readSpreadsheet(f, parseCsv); } catch (err) { setMsg({ ok: false, text: err instanceof SpreadsheetError ? err.message : "Couldn't read the file." }); return; }
                  const r = await importMarksSheet({ sectionId, yearId, term, rows });
                  if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
                  if (r.problems.length) { setProblems(r.problems); setMsg({ ok: false, text: `Nothing saved. Fix ${r.problems.length} cells.` }); return; }
                  setMsg({ ok: r.refused.length === 0, text: `${r.saved} marks saved.${r.refused.length ? ` Not saved: ${r.refused.join("; ")}.` : ""}` });
                  router.refresh();
                });
              }} />
            </label>
          </div>
          <p className="ct-hint">A number, AB or EX. Empty boxes stay as they are.</p>
          {msg && <Note ok={msg.ok}>{msg.text}</Note>}
          {problems.length > 0 && (
            <table className={`w-full text-left ${tb.table}`}>
              <thead><tr><th>Row</th><th>Column</th><th>Problem</th></tr></thead>
              <tbody>{problems.map((p, i) => <tr key={i}><td className="tabular-nums">{p.row}</td><td>{p.column}</td><td>{p.problem}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </SidePanel>
    </>
  );
}
