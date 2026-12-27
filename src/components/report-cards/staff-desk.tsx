"use client";
// Report cards of a school section for one term: how far the section is, every student's result, and the grades, remarks and days that
// go on the card. The one main step moves along: lock the marks, then publish. The printed card itself is in ./pdf.ts.
import { StudentName } from "@/ui/student-name";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { columnKeys } from "@/components/marks/keys";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { useNavigate } from "@/components/nav-progress";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { downloadPdfBook } from "@/lib/pdf";
import { reportCardPdf, type CardSnapshot } from "@/components/report-cards/pdf";
import { studentPhotos } from "@/app/dashboard/photos-action";
import { lockTerm, unlockTerm, publishCards, publishedCards, saveEntries, type EntryRow } from "@/app/dashboard/report-cards/actions";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, Input, Note, PageHead, Select } from "@/ui/parts";
import { Bar, Choices, ConfirmDialog, FactsTable, Icon, Insight, InsightRow, OpenButton, SidePanel, StateButton } from "@/ui/kit";

export type AreaOpt = { id: number; name: string; grades: string[] };
export type DeskRow = {
  studentId: number; report: Record<string, unknown>;
  published: { id: number; at: string; changed: boolean } | null;
  grades: Record<number, string>; remark: string; resultText: string; present: string; working: string;
};
type Subject = { subject: string; percent: number | null; grade: string | null; incomplete: boolean; passed: boolean | null };
type Rep = { student: { name: string; roll_no: number | null; admission_no: string | null; enrolment?: string }; total: number | null; max: number | null; percent: number | null; grade: string | null; result: string | null; incomplete: boolean; attendance: { present: number; working: number; entered: boolean } | null; subjects: Subject[] };
type Edit = { grades: Record<number, string>; remark: string; resultText: string; present: string; working: string };
const rep = (r: DeskRow) => r.report as Rep;
const fmt = (v: number | null | undefined) => (v == null ? "" : Number.isInteger(v) ? String(v) : v.toFixed(1));
const students = (n: number) => `${n} student${n === 1 ? "" : "s"}`;
const cards = (n: number) => `${n} card${n === 1 ? "" : "s"}`;
const missing = (r: Rep) => r.subjects.filter((s) => s.incomplete).map((s) => s.subject).join(", ") || "All subjects";
const weak = (r: Rep) => r.subjects.filter((s) => s.passed === false).map((s) => s.subject);
const resultWord = (r: Rep) => (r.result === "pass" ? "Pass" : r.result === "needs_improvement" ? "Needs improvement" : r.result === "no_marks" ? "No marks" : "");
const Card = ({ row }: { row: DeskRow }) => (row.published ? row.published.changed ? <Chip tone="bad">Changed after publishing</Chip> : <Chip tone="ok">Published</Chip> : rep(row).incomplete ? <Chip tone="bad">Marks missing</Chip> : <Chip>Not published</Chip>);

export type Place = { sections: { id: number; label: string }[]; sectionId: number; terms: { term: number; name: string; locked: boolean }[]; term: number };
/** Which section and which term: the same two choices above the desk and above its empty pages. */
export function PlacePicker({ sections, sectionId, terms, term, children }: Place & { children?: React.ReactNode }) {
  const navigate = useNavigate();
  const go = (s: number, t?: number) => navigate(`/dashboard/report-cards?section=${s}${t == null ? "" : `&term=${t}`}`);
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <FilterBar className="mb-0!">
        {sections.length > 1 ? <Filter label="Section" value={String(sectionId)} changed={sectionId !== sections[0].id} onChange={(v) => go(Number(v), terms.length ? term : undefined)} options={sections.map((s) => ({ value: String(s.id), label: s.label }))} /> : <span className="font-semibold">{sections[0]?.label}</span>}
        {terms.length > 5 && <Filter label="Term" value={String(term)} changed={term !== terms[0].term} onChange={(v) => go(sectionId, Number(v))} options={terms.map((t) => ({ value: String(t.term), label: t.locked && t.term ? `${t.name}, locked` : t.name }))} />}
      </FilterBar>
      {terms.length > 1 && terms.length <= 5 && <Choices label="Term" value={String(term)} onChange={([v]) => go(sectionId, Number(v))} options={terms.map((t) => ({ value: String(t.term), label: t.locked && t.term ? `${t.name}, locked` : t.name }))} />}
      {children}
    </div>
  );
}

export function ReportCardsDesk({ place, termLocked, canUnlock, rows, areas, isFinal, verifyBase }: { place: Place; termLocked: boolean; canUnlock: boolean; rows: DeskRow[]; areas: AreaOpt[]; isFinal: boolean; verifyBase: string }) {
  const { sectionId, term } = place;
  const start0 = useMemo(() => Object.fromEntries(rows.map((r) => [r.studentId, { grades: { ...r.grades }, remark: r.remark, resultText: r.resultText, present: r.present, working: r.working }])) as Record<number, Edit>, [rows]);
  const [edits, setEdits] = useState<Record<number, Edit>>(start0);
  const [mode, setMode] = useState<"results" | "entry">("results");
  const [panel, setPanel] = useState<"fill" | number | null>(null);
  const [ask, setAsk] = useState<"lock" | "unlock" | "publish" | "again" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const at = (id: number) => edits[id] ?? start0[id];
  const same = (a: Edit, b: Edit) => a.remark === b.remark && a.resultText === b.resultText && a.present === b.present && a.working === b.working && areas.every((x) => (a.grades[x.id] ?? "") === (b.grades[x.id] ?? ""));
  const changed = rows.filter((r) => !same(at(r.studentId), start0[r.studentId]));
  const halfDays = changed.filter((r) => { const e = at(r.studentId); return !!e.present.trim() !== !!e.working.trim(); });
  const incomplete = rows.filter((r) => rep(r).incomplete);
  const unpublished = rows.filter((r) => !r.published && rep(r).result !== "no_marks");
  const readyNew = unpublished.filter((r) => !rep(r).incomplete);
  const again = rows.filter((r) => !rep(r).incomplete);
  const stale = rows.filter((r) => r.published?.changed), out = rows.filter((r) => r.published);
  const set = (sid: number, patch: Partial<Edit>) => { setMsg(null); setEdits((e) => ({ ...e, [sid]: { ...(e[sid] ?? start0[sid]), ...patch } })); };
  const fill = (patch: (e: Edit) => Edit) => { setMsg(null); setEdits(Object.fromEntries(rows.map((r) => [r.studentId, patch(at(r.studentId))]))); };
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => { setMsg(null); start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error ?? "Could not save. Try again." });
    if (r.ok) setAsk(null);
    router.refresh();
  }); };
  const save = () => {
    if (halfDays.length) { setMsg({ ok: false, text: `Give both days present and working days for ${halfDays.slice(0, 3).map((r) => rep(r).student.name).join(", ")}${halfDays.length > 3 ? ` and ${halfDays.length - 3} more` : ""}` }); return; }
    run(() => saveEntries({ term, rows: changed.map((r): EntryRow => { const e = at(r.studentId); return { studentId: r.studentId, grades: areas.map((a) => ({ areaId: a.id, grade: e.grades[a.id] ?? "" })), remark: e.remark, resultText: e.resultText, present: e.present, working: e.working }; }) }));
  };
  const download = () => { setMsg(null); start(async () => {
    const r = await publishedCards(sectionId, term);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    if (!r.cards.length) { setMsg({ ok: false, text: "No published report cards yet." }); return; }
    const pics = await studentPhotos(r.cards.map((c) => c.studentId));
    const noPic = r.cards.filter((c) => !pics[c.studentId]).length;
    if (noPic) setMsg({ ok: false, text: `${cards(noPic)} without a photo. Add photos in Students, Manage records, Student photos.` });
    await downloadPdfBook(r.cards.map((c) => reportCardPdf(c.snapshot as CardSnapshot, verifyBase + c.token, pics[c.studentId] ?? null)), `Report cards ${term === 0 ? "year-end" : `term ${term}`}`);
  }); };
  const cur = typeof panel === "number" ? rows.find((r) => r.studentId === panel) : undefined;
  const share = (k: number) => (rows.length ? (k / rows.length) * 100 : 0);
  const saver = <StateButton state={pending ? "working" : "ready"} ready={changed.length ? `Save ${students(changed.length)}` : "Save"} working="Saving" done="Saved" disabled={!changed.length} onClick={save} />;
  const failed = msg && !msg.ok ? msg.text : null;
  const askFor = (a: typeof ask) => { setMsg(null); setAsk(a); };

  return (
    <div>
      <UnsavedGuard dirty={changed.length > 0 && !pending} what="report card details" />
      <PageHead title="Report cards">
        {out.length > 0 && <Btn icon="download-simple" disabled={pending} onClick={download}>Download PDFs</Btn>}
        {!isFinal && termLocked && canUnlock && <Btn disabled={pending} onClick={() => askFor("unlock")}>Unlock marks</Btn>}
        {out.length > 0 && termLocked && <Btn disabled={pending} onClick={() => askFor("again")}>Publish again</Btn>}
        {!isFinal && !termLocked && rows.length > 0 && <Btn kind="primary" icon="lock" disabled={pending} onClick={() => askFor("lock")}>Lock marks</Btn>}
        {termLocked && readyNew.length > 0 && <Btn kind="primary" disabled={pending} onClick={() => askFor("publish")}>{`Publish ${cards(readyNew.length)}`}</Btn>}
      </PageHead>
      <PlacePicker {...place} />
      {!rows.length ? <Empty art="no-students" icon="students" title="No students in this section" /> : <>
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="Marks complete" figure={rows.length - incomplete.length} word={`/${students(rows.length)}`}><Bar pct={share(rows.length - incomplete.length)} label={`${rows.length - incomplete.length} of ${rows.length} students have all their marks`} /></Insight>
          <Insight title="Marks" figure={termLocked ? "Locked" : "Open"} word={termLocked ? undefined : isFinal ? "Lock every term first" : "Lock them when they are final"} />
          <Insight title="Published" figure={out.length} word={`/${students(rows.length)}`}><Bar pct={share(out.length)} label={`${out.length} of ${rows.length} cards published`} /></Insight>
          {stale.length > 0 && <Insight title="Changed after publishing" figure={stale.length} bad word="Publish again to include it" />}
        </InsightRow>
        {msg && !ask && mode === "results" && <div className="mb-4"><Note ok={msg.ok}>{msg.text}</Note></div>}
        {termLocked && unpublished.length > readyNew.length && <p className="mb-4">{students(unpublished.length - readyNew.length)} with marks missing cannot be published. Enter the marks or mark them exempt.</p>}
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Choices label="Show" value={mode} onChange={([v]) => setMode(v as typeof mode)} options={[{ value: "results", label: "Results" }, { value: "entry", label: areas.length ? "Grades, remarks and days" : "Remarks and days" }]} />
          {mode === "entry" && <Btn className="ml-auto" onClick={() => setPanel("fill")}>Fill for everyone</Btn>}
        </div>
        {mode === "results" ? (
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th className="w-14 text-center max-lg:hidden">Roll</th><th>Student</th><th className="text-right max-lg:hidden">Total</th><th className="text-right">Percent</th><th className="text-center max-lg:hidden">Grade</th><th className="max-lg:hidden">Result</th><th className="text-center max-lg:hidden">Attendance</th><th>Card</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{rows.map((row) => {
              const r = rep(row);
              return (
                <tr key={row.studentId} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) setPanel(row.studentId); }}>
                  <td className="text-center tabular-nums max-lg:hidden">{r.student.roll_no}</td>
                  <th scope="row"><StudentName id={row.studentId} name={r.student.name}>{r.student.name}{r.student.enrolment && r.student.enrolment !== "active" && <span className="font-normal capitalize"> ({r.student.enrolment.replaceAll("_", " ")})</span>}</StudentName></th>
                  <td className="whitespace-nowrap text-right tabular-nums max-lg:hidden">{r.max ? `${fmt(r.total)}/${fmt(r.max)}` : ""}</td><td className="text-right tabular-nums">{r.percent == null ? "" : `${fmt(r.percent)}%`}</td><td className="text-center max-lg:hidden">{r.grade}</td>
                  <td className="max-lg:hidden">{resultWord(r)}</td><td className="whitespace-nowrap text-center tabular-nums max-lg:hidden">{r.attendance ? `${r.attendance.present}/${r.attendance.working}` : ""}</td>
                  <td><Card row={row} /></td><td className="kc-go"><OpenButton label={r.student.name} open={panel === row.studentId} onClick={() => setPanel(row.studentId)} /></td>
                </tr>);
            })}</tbody>
          </table>
        ) : <>
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th>Student</th>{areas.map((a) => <th key={a.id} className="max-lg:hidden">{a.name}</th>)}<th className="max-lg:hidden">Days present</th><th className="max-lg:hidden">Working days</th><th className="max-lg:hidden lg:w-[26%]">Remark</th>{isFinal && <th className="max-lg:hidden lg:w-[18%]">Result line</th>}<th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{rows.map((row) => {
              const e = at(row.studentId), name = rep(row).student.name, id = row.studentId;
              return (
                <tr key={id}>
                  <th scope="row"><StudentName id={id} name={name} /></th>
                  {areas.map((a) => <td key={a.id} className="max-lg:hidden"><GradeSelect label={`${name}: ${a.name}`} area={a} value={e.grades[a.id] ?? ""} onChange={(g) => set(id, { grades: { ...e.grades, [a.id]: g } })} /></td>)}
                  <td className="max-lg:hidden"><Input className="w-20!" aria-label={`${name}: days present`} inputMode="numeric" data-col="present" enterKeyHint="next" onKeyDown={columnKeys} value={e.present} onChange={(ev) => set(id, { present: ev.target.value })} /></td>
                  <td className="max-lg:hidden"><Input className="w-20!" aria-label={`${name}: working days`} inputMode="numeric" data-col="working" enterKeyHint="next" onKeyDown={columnKeys} value={e.working} onChange={(ev) => set(id, { working: ev.target.value })} /></td>
                  <td className="max-lg:hidden"><Input aria-label={`${name}: remark`} data-col="remark" enterKeyHint="next" onKeyDown={columnKeys} value={e.remark} maxLength={500} onChange={(ev) => set(id, { remark: ev.target.value })} /></td>
                  {isFinal && <td className="max-lg:hidden"><Input aria-label={`${name}: result line`} placeholder="Promoted to" data-col="result" enterKeyHint="next" onKeyDown={columnKeys} value={e.resultText} maxLength={120} onChange={(ev) => set(id, { resultText: ev.target.value })} /></td>}
                  <td className="kc-go"><OpenButton label={name} open={panel === id} onClick={() => setPanel(id)} /></td>
                </tr>);
            })}</tbody>
          </table>
          <div className={`kc-save ${tb.save}`} role="region" aria-label="Save">
            <p aria-live="polite" className={failed ? "kc-warn" : undefined}>{failed ? <><Icon name="warning-circle" size={18} />{failed}</> : changed.length ? `${students(changed.length)} not saved` : msg?.ok ? msg.text : "Empty days are counted from the register"}</p>
            {saver}
          </div>
        </>}
      </>}

      <ConfirmDialog open={ask === "lock"} onClose={() => setAsk(null)} busy={pending} error={failed} title="Lock the marks?" confirm="Lock marks" keep="Not now" onConfirm={() => run(() => lockTerm(sectionId, term))}>Marks and exams cannot change until the office unlocks them.</ConfirmDialog>
      <ConfirmDialog open={ask === "unlock"} onClose={() => setAsk(null)} busy={pending} error={failed} title="Unlock the marks?" confirm="Unlock marks" keep="Keep locked" onConfirm={() => run(() => unlockTerm(sectionId, term))}>Teachers can change marks again.</ConfirmDialog>
      <ConfirmDialog open={ask === "publish"} onClose={() => setAsk(null)} busy={pending} error={failed} title={`Publish ${cards(readyNew.length)}?`} confirm="Publish" keep="Not now" onConfirm={() => run(() => publishCards(sectionId, term, readyNew.map((r) => r.studentId)))}>Parents and students see them at once.</ConfirmDialog>
      <ConfirmDialog open={ask === "again"} onClose={() => setAsk(null)} busy={pending} error={failed} title="Replace every published card?" confirm="Publish again" keep="Not now" onConfirm={() => run(() => publishCards(sectionId, term, again.map((r) => r.studentId)))}>Old printed copies show as replaced. Parents are not told again.</ConfirmDialog>

      <SidePanel open={panel === "fill" || !!cur} onClose={() => setPanel(null)} title={cur ? rep(cur).student.name : "Fill for everyone"}>
        {panel === "fill" && <FillAll areas={areas} onDone={(grades, working) => { fill((e) => ({ ...e, grades: { ...e.grades, ...grades }, working: working || e.working })); setPanel(null); }} />}
        {cur && <Student key={cur.studentId} row={cur} edit={at(cur.studentId)} areas={areas} isFinal={isFinal} set={(p) => set(cur.studentId, p)} saver={saver} msg={msg} />}
      </SidePanel>
    </div>
  );
}

const GradeSelect = ({ id, label, area, value, onChange }: { id?: string; label?: string; area: AreaOpt; value: string; onChange: (v: string) => void }) => (
  <Select id={id} aria-label={label} className="w-24!" value={value} onChange={(e) => onChange(e.target.value)}><option value="">None</option>{area.grades.map((g) => <option key={g}>{g}</option>)}</Select>
);

function FillAll({ areas, onDone }: { areas: AreaOpt[]; onDone: (grades: Record<number, string>, working: string) => void }) {
  const [grades, setGrades] = useState<Record<number, string>>({});
  const [working, setWorking] = useState("");
  const some = Object.values(grades).some(Boolean) || !!working.trim();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); onDone(Object.fromEntries(Object.entries(grades).filter(([, g]) => g)), working.trim()); }}>
      {areas.map((a) => <Fld key={a.id} label={a.name} htmlFor={`fa-${a.id}`}><Select id={`fa-${a.id}`} value={grades[a.id] ?? ""} onChange={(e) => setGrades({ ...grades, [a.id]: e.target.value })}><option value="">Leave as it is</option>{a.grades.map((g) => <option key={g}>{g}</option>)}</Select></Fld>)}
      <Fld label="Working days" htmlFor="fa-w"><Input id="fa-w" inputMode="numeric" className="w-28!" value={working} onChange={(e) => setWorking(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={!some}>Fill in</Btn>
      <p>You can change single students after this. Nothing is saved until you press Save.</p>
    </form>
  );
}

// One student: the result, subject by subject, and what goes on the card beside the marks.
function Student({ row, edit: e, areas, isFinal, set, saver, msg }: { row: DeskRow; edit: Edit; areas: AreaOpt[]; isFinal: boolean; set: (p: Partial<Edit>) => void; saver: React.ReactNode; msg: { ok: boolean; text: string } | null }) {
  const r = rep(row), w = weak(r);
  return (
    <div className="flex flex-col gap-7">
      <FactsTable facts={[["Roll number", r.student.roll_no], ["Admission no", r.student.admission_no], ["Total", r.max ? `${fmt(r.total)}/${fmt(r.max)}` : null], ["Percent", r.percent == null ? null : `${fmt(r.percent)}%`], ["Grade", r.grade], ["Result", resultWord(r)], ["Weak in", w.join(", ")], ["Marks missing", r.incomplete && missing(r)],
        ["Attendance", r.attendance && `${r.attendance.present}/${r.attendance.working} days`], ["Card", <Card key="c" row={row} />]]} />
      {r.subjects.length > 0 && <table className="kc-table w-full">
        <thead><tr><th>Subject</th><th className="text-right">Percent</th><th className="text-center">Grade</th></tr></thead>
        <tbody>{r.subjects.map((s) => <tr key={s.subject}><th scope="row">{s.subject}</th>{s.incomplete ? <td colSpan={2}><Chip tone="bad">Marks missing</Chip></td> : <><td className="text-right tabular-nums">{s.percent == null ? "" : `${fmt(s.percent)}%`}</td><td className="text-center">{s.grade}</td></>}</tr>)}</tbody>
      </table>}
      <section className="flex flex-col gap-4">
        <h3 className="text-[15.5px] font-semibold">On the card</h3>
        {areas.map((a) => <Fld key={a.id} label={a.name} htmlFor={`st-${a.id}`}><GradeSelect id={`st-${a.id}`} area={a} value={e.grades[a.id] ?? ""} onChange={(g) => set({ grades: { ...e.grades, [a.id]: g } })} /></Fld>)}
        <div className="grid grid-cols-2 gap-3">
          <Fld label="Days present" htmlFor="st-p"><Input id="st-p" inputMode="numeric" value={e.present} onChange={(ev) => set({ present: ev.target.value })} /></Fld>
          <Fld label="Working days" htmlFor="st-w"><Input id="st-w" inputMode="numeric" value={e.working} onChange={(ev) => set({ working: ev.target.value })} /></Fld>
        </div>
        <Fld label="Remark" htmlFor="st-r"><Input id="st-r" maxLength={500} value={e.remark} onChange={(ev) => set({ remark: ev.target.value })} /></Fld>
        {isFinal && <Fld label="Result line" htmlFor="st-l"><Input id="st-l" placeholder="Promoted to" maxLength={120} value={e.resultText} onChange={(ev) => set({ resultText: ev.target.value })} /></Fld>}
        <div>{saver}</div>
        {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      </section>
    </div>
  );
}
