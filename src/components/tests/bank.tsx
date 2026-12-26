"use client";
// The question bank of a subject: kept by its teachers (and the examinations department), reused in tests. Picked
// questions are copied into the test; a test's pools then give each student N of them at random.
import { useEffect, useMemo, useState } from "react";
import { bankList, bankSave, bankArchive, type BankQ } from "@/app/dashboard/tests/proctor-actions";
import { Facts, PanelButton, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, num, useAct } from "@/components/student/records";
import { Btn, Empty, Filter, FilterBar, Fld, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Checkbox, SidePanel } from "@/ui/kit";

export const BANK_KIND: Record<string, string> = { single: "Multiple choice", multi: "Checkboxes", dropdown: "Dropdown", truefalse: "True or false", number: "Number", text: "Short answer",
  short: "Paragraph", long: "Long answer", file: "File upload", scale: "Linear scale", grid: "Grid" };

function useBank(subjectId: number, archived = false) {
  const [rows, setRows] = useState<BankQ[] | null | undefined>(undefined);
  const load = () => void bankList(subjectId, archived).then(setRows);
  useEffect(load, [subjectId, archived]);
  return { rows, load };
}
type Look = { topic: string; diff: string; q: string };
const none: Look = { topic: "", diff: "", q: "" };
const LEVEL: Record<string, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };
const match = (r: BankQ, f: Look) => (!f.topic || r.topic === f.topic) && (!f.diff || r.difficulty === f.diff) && (!f.q.trim() || r.prompt.toLowerCase().includes(f.q.trim().toLowerCase()));

const about = (r: BankQ) => [BANK_KIND[r.kind] ?? r.kind, `${num(r.marks)} mark${Number(r.marks) === 1 ? "" : "s"}`, r.topic, r.difficulty ? LEVEL[r.difficulty] ?? r.difficulty : null].filter(Boolean).join(", ");
/** Topic, difficulty and search: the filters of both lists of questions. */
function LookFilters({ rows, f, set }: { rows: BankQ[]; f: Look; set: (x: Look) => void }) {
  const topics = [...new Set(rows.map((r) => r.topic).filter(Boolean))] as string[];
  return (
    <>
      {topics.length > 0 && <Filter label="Topic" value={f.topic} changed={!!f.topic} onChange={(topic) => set({ ...f, topic })} options={[{ value: "", label: "Every topic" }, ...topics.map((x) => ({ value: x, label: x }))]} />}
      <Filter label="Difficulty" value={f.diff} changed={!!f.diff} onChange={(diff) => set({ ...f, diff })} options={[{ value: "", label: "Any" }, ...Object.entries(LEVEL).map(([value, label]) => ({ value, label }))]} />
    </>
  );
}

/** In the test builder's side panel: tick questions from the bank and add them, into a pool if wanted. */
export function BankPicker({ subjectId, onAdd }: { subjectId: number; onAdd: (qs: BankQ[], pool: string) => void }) {
  const { rows } = useBank(subjectId);
  const [f, setF] = useState(none);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [pool, setPool] = useState("");
  const shown = useMemo(() => (rows ?? []).filter((r) => match(r, f)), [rows, f]);
  if (rows === undefined) return <p role="status">Opening the bank</p>;
  if (rows === null) return <Note ok={false}>The bank could not be opened. Refresh the page.</Note>;
  if (!rows.length) return <p>The bank of this subject is empty. Save a test&apos;s questions to it first.</p>;
  const flip = (id: number, on: boolean) => setSel((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  return (
    <div className="space-y-5">
      <Input type="search" aria-label="Find a question" placeholder="Find a question" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      <div className="flex flex-wrap gap-2"><LookFilters rows={rows} f={f} set={setF} /></div>
      <div className="max-h-[50vh] space-y-1 overflow-y-auto">{shown.map((r) => <Checkbox key={r.id} label={r.prompt} help={about(r)} checked={sel.has(r.id)} onChange={(e) => flip(r.id, e.target.checked)} />)}{!shown.length && <p>Nothing matches.</p>}</div>
      {shown.length > 1 && <Btn size={28} onClick={() => setSel(new Set(shown.map((r) => r.id)))}>Tick all {shown.length}</Btn>}
      <Fld label="Put them in a pool" hint="A name, like Unit 1. Empty: no pool" htmlFor="bp-pool"><Input id="bp-pool" value={pool} onChange={(e) => setPool(e.target.value)} /></Fld>
      <Btn kind="primary" disabled={!sel.size} onClick={() => onAdd(rows.filter((r) => sel.has(r.id)), pool.trim())}>Add {sel.size || ""} question{sel.size === 1 ? "" : "s"}</Btn>
    </div>
  );
}

/** The bank page: a subject's questions in one table; adding one, and putting one away, at the side. */
export function BankManager({ subjects }: { subjects: { id: number; name: string }[] }) {
  const [sub, setSub] = useState(subjects[0]?.id ?? 0);
  const [archived, setArchived] = useState(false);
  const { rows, load } = useBank(sub, archived);
  const [f, setF] = useState(none);
  const [open, setOpen] = usePanelOpen<string>(null);
  const { pending, run, problem, said, hush } = useAct();
  const now = rows?.find((r) => String(r.id) === open), subject = subjects.find((s) => s.id === sub);
  const list = (rows ?? []).filter((r) => match(r, f));
  return (
    <div>
      <PageHead title="Question bank" back={{ href: "/dashboard/tests", label: "Tests" }}>{subject && <PanelButton icon="new" label="Add a question"><AddQuestion key={sub} sub={sub} onDone={load} /></PanelButton>}</PageHead>
      {!subject ? <Empty icon="classes" title="You teach no subject this year" /> : <>
        <FilterBar label="Question filters" clear={f.topic || f.diff || f.q || archived ? () => { setF(none); setArchived(false); } : null}
          right={<div className="w-64"><Input type="search" aria-label="Find a question" placeholder="Find a question" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>}>
          <Filter label="Subject" value={String(sub)} onChange={(v) => { setSub(Number(v)); setF(none); }} options={subjects.map((s) => ({ value: String(s.id), label: s.name }))} />
          <LookFilters rows={rows ?? []} f={f} set={setF} />
          <Filter label="Show" value={archived ? "1" : ""} changed={archived} onChange={(v) => setArchived(!!v)} options={[{ value: "", label: "In use" }, { value: "1", label: "Put away too" }]} />
        </FilterBar>
        {rows === undefined ? <p role="status">Opening the bank</p> : rows === null ? <Note ok={false}>The bank could not be opened. Refresh the page.</Note> : (
          <Records art="no-results" title="Questions" rows={list} rowKey={(r) => String(r.id)} name={(r) => r.prompt} none={rows.length ? "Nothing matches" : "No questions yet"} page={40} open={open} onOpen={setOpen} cols={[
            { head: "Question", cell: (r) => <span className="line-clamp-2">{r.prompt}</span>, lead: true }, { head: "Kind", cell: (r) => BANK_KIND[r.kind] ?? r.kind, width: "16%" }, { head: "Topic", cell: (r) => r.topic, width: "14%" },
            { head: "Difficulty", cell: (r) => (r.difficulty ? LEVEL[r.difficulty] ?? r.difficulty : ""), width: "11%" }, { head: "Marks", cell: (r) => num(r.marks), align: "r", width: "8%" }, { head: "Used in tests", cell: (r) => r.used || "", align: "r", width: "12%" },
          ]} />)}
      </>}
      <SidePanel open={!!now} onClose={() => setOpen(null)} title="Question" foot={now && <Btn disabled={pending} onClick={() => run(() => bankArchive(now.id, !now.archived), () => { setOpen(null); load(); })}>{now.archived ? "Bring back" : "Put away"}</Btn>}>
        {now && <div className="space-y-5"><p className="whitespace-pre-line font-semibold">{now.prompt}</p>
          {!!now.options?.length && <ul className="space-y-1">{now.options.map((o, i) => <li key={i}>{i + 1}. {o}</li>)}</ul>}
          <Facts facts={[["Kind", BANK_KIND[now.kind] ?? now.kind], ["Marks", num(now.marks)], ["Minus if wrong", Number(now.negative) ? num(now.negative) : null], ["Topic", now.topic], ["Difficulty", now.difficulty ? LEVEL[now.difficulty] ?? now.difficulty : null], ["Used in", now.used ? `${now.used} test${now.used === 1 ? "" : "s"}` : "No test yet"]]} />
          {problem && <Note ok={false}>{problem}</Note>}</div>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </div>
  );
}

type Draft = { kind: string; prompt: string; options: string; correct: string; marks: string; negative: string; topic: string; difficulty: string };
const blank: Draft = { kind: "single", prompt: "", options: "", correct: "", marks: "1", negative: "0", topic: "", difficulty: "" };

function AddQuestion({ sub, onDone }: { sub: number; onDone: () => void }) {
  const [d, setD] = useState<Draft>(blank);
  const { pending, run, problem, said } = useAct();
  const choice = ["single", "multi", "dropdown"].includes(d.kind), hand = ["short", "long", "file"].includes(d.kind);
  const put = (x: Partial<Draft>) => setD({ ...d, ...x });
  const add = () => {
    const opts = d.options.split("\n").map((x) => x.trim()).filter(Boolean);
    const idx = d.correct.split(/[\s,]+/).map((x) => Number(x) - 1).filter((x) => Number.isInteger(x) && x >= 0);
    const answer = d.kind === "single" || d.kind === "dropdown" ? idx[0] ?? null : d.kind === "multi" ? idx : d.kind === "truefalse" ? d.correct.trim().toLowerCase().startsWith("t")
      : d.kind === "number" ? { value: Number(d.correct), tolerance: 0 } : d.kind === "text" ? d.correct.split("\n").map((x) => x.trim()).filter(Boolean) : null;
    run(() => bankSave(null, { subject_id: sub, kind: d.kind, prompt: d.prompt, options: choice ? opts : [], answer, marks: Number(d.marks) || 1, negative: Number(d.negative) || 0, topic: d.topic, difficulty: d.difficulty }),
      () => { setD({ ...blank, kind: d.kind, correct: d.kind === "truefalse" ? "true" : "", topic: d.topic, difficulty: d.difficulty }); onDone(); }, "Question added.");
  };
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <Fld label="Question" htmlFor="bq-p"><Textarea required id="bq-p" rows={3} value={d.prompt} onChange={(e) => put({ prompt: e.target.value })} /></Fld>
      <Fld label="Kind of answer" htmlFor="bq-k"><Select id="bq-k" value={d.kind} onChange={(e) => put({ kind: e.target.value, correct: e.target.value === "truefalse" ? "true" : "" })}>{["single", "multi", "dropdown", "truefalse", "number", "text", "short", "long", "file"].map((k) => <option key={k} value={k}>{BANK_KIND[k]}</option>)}</Select></Fld>
      {choice && <Fld label="Choices" hint="One in each line" htmlFor="bq-o"><Textarea id="bq-o" rows={4} value={d.options} onChange={(e) => put({ options: e.target.value })} /></Fld>}
      {hand ? <p>Marked by hand after the test.</p> : d.kind === "text" ? <Fld label="Accepted answers" hint="One in each line" htmlFor="bq-c"><Textarea id="bq-c" rows={2} value={d.correct} onChange={(e) => put({ correct: e.target.value })} /></Fld>
        : d.kind === "truefalse" ? <Fld label="Correct answer" htmlFor="bq-c"><Select id="bq-c" value={d.correct || "true"} onChange={(e) => put({ correct: e.target.value })}><option value="true">True</option><option value="false">False</option></Select></Fld>
        : <Fld label="Correct answer" hint={choice ? (d.kind === "multi" ? "The numbers of the correct choices, like 1, 3" : "The number of the correct choice, like 2") : "The number"} htmlFor="bq-c"><Input id="bq-c" value={d.correct} onChange={(e) => put({ correct: e.target.value })} /></Fld>}
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Marks" htmlFor="bq-m"><Input id="bq-m" inputMode="decimal" value={d.marks} onChange={(e) => put({ marks: e.target.value })} /></Fld>
        {!hand && <Fld label="Minus if wrong" htmlFor="bq-n"><Input id="bq-n" inputMode="decimal" value={d.negative} onChange={(e) => put({ negative: e.target.value })} /></Fld>}
        <Fld label="Topic" htmlFor="bq-t"><Input id="bq-t" value={d.topic} onChange={(e) => put({ topic: e.target.value })} /></Fld>
        <Fld label="Difficulty" htmlFor="bq-d"><Select id="bq-d" value={d.difficulty} onChange={(e) => put({ difficulty: e.target.value })}><option value="">Not set</option>{Object.entries(LEVEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Fld>
      </div>
      {problem ? <Note ok={false}>{problem}</Note> : said && !d.prompt && <Note ok>{said.text}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !d.prompt.trim()}>{pending ? "Adding" : "Add to the bank"}</Btn>
    </form>
  );
}
