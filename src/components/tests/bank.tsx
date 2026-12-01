"use client";
// The question bank of a subject: kept by its teachers (and the examinations department), reused in tests. Picked
// questions are copied into the test; a test's pools then give each student N of them at random.
import { useEffect, useMemo, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { bankList, bankSave, bankArchive, type BankQ } from "@/app/dashboard/tests/proctor-actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
export const BANK_KIND: Record<string, string> = { single: "Multiple choice", multi: "Checkboxes", dropdown: "Dropdown", truefalse: "True or false", number: "Number", text: "Short answer",
  short: "Paragraph", long: "Long answer", file: "File upload", scale: "Linear scale", grid: "Grid" };

function useBank(subjectId: number, archived = false) {
  const [rows, setRows] = useState<BankQ[] | null | undefined>(undefined);
  const load = () => void bankList(subjectId, archived).then(setRows);
  useEffect(load, [subjectId, archived]);
  return { rows, load };
}
function Filters({ rows, f, setF }: { rows: BankQ[]; f: { topic: string; diff: string; q: string }; setF: (x: { topic: string; diff: string; q: string }) => void }) {
  const topics = [...new Set(rows.map((r) => r.topic).filter(Boolean))] as string[];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select className="h-8" aria-label="Topic" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}><option value="">All topics</option>{topics.map((t) => <option key={t}>{t}</option>)}</Select>
      <Select className="h-8" aria-label="Difficulty" value={f.diff} onChange={(e) => setF({ ...f, diff: e.target.value })}><option value="">Any difficulty</option><option value="easy">easy</option><option value="medium">medium</option><option value="hard">hard</option></Select>
      <Input className="h-8 w-56" aria-label="Find in questions" placeholder="Find" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
    </div>);
}
const match = (r: BankQ, f: { topic: string; diff: string; q: string }) => (!f.topic || r.topic === f.topic) && (!f.diff || r.difficulty === f.diff) && (!f.q.trim() || r.prompt.toLowerCase().includes(f.q.trim().toLowerCase()));

/** In the test builder: tick questions from the bank and add them (optionally into a pool). */
export function BankPicker({ subjectId, onAdd, onClose }: { subjectId: number; onAdd: (qs: BankQ[], pool: string) => void; onClose: () => void }) {
  const { rows } = useBank(subjectId);
  const [f, setF] = useState({ topic: "", diff: "", q: "" });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [pool, setPool] = useState("");
  const shown = useMemo(() => (rows ?? []).filter((r) => match(r, f)), [rows, f]);
  return (
    <Card className="border-[#0F6CBD]">
      <CardHeader title="Add from the question bank" />
      <CardBody className="space-y-2 text-[13px]">
        {rows === undefined ? <p className="text-ink-500">Loading…</p> : rows === null ? <p className="text-down">The bank could not be opened.</p> : rows.length === 0 ? <p className="text-ink-500">This subject&apos;s bank is empty. Save a test&apos;s questions to it, or add questions under Question bank.</p> : <>
          <Filters rows={rows} f={f} setF={setF} />
          <div className="max-h-80 space-y-1 overflow-y-auto">{shown.map((r) => (
            <label key={r.id} className="flex items-start gap-2 rounded-sm px-1 py-1 hover:bg-panel">
              <input type="checkbox" className="mt-1" checked={sel.has(r.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(r.id); else n.delete(r.id); setSel(n); }} />
              <span><span className="text-ink-900">{r.prompt}</span><span className="block text-[12px] text-ink-500">{BANK_KIND[r.kind] ?? r.kind} · {Number(r.marks)} mark{Number(r.marks) === 1 ? "" : "s"}{r.topic ? ` · ${r.topic}` : ""}{r.difficulty ? ` · ${r.difficulty}` : ""}{r.used ? ` · used in ${r.used} test${r.used === 1 ? "" : "s"}` : ""}</span></span>
            </label>))}</div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="text-[12px] text-[#0F6CBD] hover:underline" onClick={() => setSel(new Set(shown.map((r) => r.id)))}>Tick all shown ({shown.length})</button>
            <label className="flex items-center gap-1">Into pool<Input className="h-8 w-32" aria-label="Pool name" placeholder="none" value={pool} onChange={(e) => setPool(e.target.value)} /></label>
            <Button size="sm" disabled={!sel.size} onClick={() => onAdd((rows ?? []).filter((r) => sel.has(r.id)), pool.trim())}>Add {sel.size || ""} question{sel.size === 1 ? "" : "s"}</Button>
          </div></>}
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </CardBody>
    </Card>);
}

type Draft = { kind: string; prompt: string; options: string; correct: string; marks: string; negative: string; topic: string; difficulty: string };
const blank: Draft = { kind: "single", prompt: "", options: "", correct: "", marks: "1", negative: "0", topic: "", difficulty: "" };

/** The bank page: add questions, see and put away the subject's questions. */
export function BankManager({ subjects }: { subjects: { id: number; name: string }[] }) {
  const [sub, setSub] = useState(subjects[0]?.id ?? 0);
  const [archived, setArchived] = useState(false);
  const { rows, load } = useBank(sub, archived);
  const [f, setF] = useState({ topic: "", diff: "", q: "" });
  const [d, setD] = useState<Draft>(blank);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (!subjects.length) return <p className="text-[13px] text-ink-500">You teach no subject this year, so there is no bank to keep.</p>;
  const choice = ["single", "multi", "dropdown"].includes(d.kind);
  const add = () => start(async () => {
    const opts = d.options.split("\n").map((x) => x.trim()).filter(Boolean);
    const idx = d.correct.split(/[\s,]+/).map((x) => Number(x) - 1).filter((x) => Number.isInteger(x) && x >= 0);
    const answer = d.kind === "single" || d.kind === "dropdown" ? idx[0] ?? null : d.kind === "multi" ? idx : d.kind === "truefalse" ? d.correct.trim().toLowerCase().startsWith("t")
      : d.kind === "number" ? { value: Number(d.correct), tolerance: 0 } : d.kind === "text" ? d.correct.split("\n").map((x) => x.trim()).filter(Boolean) : null;
    const r = await bankSave(null, { subject_id: sub, kind: d.kind, prompt: d.prompt, options: choice ? opts : [], answer, marks: Number(d.marks) || 1, negative: Number(d.negative) || 0, topic: d.topic, difficulty: d.difficulty });
    setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error });
    if (r.ok) { setD({ ...blank, kind: d.kind, topic: d.topic, difficulty: d.difficulty }); load(); }
  });
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-2"><Select className="h-8" aria-label="Subject" value={sub} onChange={(e) => setSub(Number(e.target.value))}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Show put-away questions</label></div>
      <Card><CardHeader title="Add a question" /><CardBody className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Select className="h-8" aria-label="Kind" value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value, correct: "" })}>{["single", "multi", "dropdown", "truefalse", "number", "text", "short", "long", "file"].map((k) => <option key={k} value={k}>{BANK_KIND[k]}</option>)}</Select>
          <Input className="h-8 w-40" aria-label="Topic" placeholder="Topic (Unit 1)" value={d.topic} onChange={(e) => setD({ ...d, topic: e.target.value })} />
          <Select className="h-8" aria-label="Difficulty" value={d.difficulty} onChange={(e) => setD({ ...d, difficulty: e.target.value })}><option value="">Difficulty</option><option value="easy">easy</option><option value="medium">medium</option><option value="hard">hard</option></Select>
          <label className="flex items-center gap-1">Marks<Input className="h-8 w-14" aria-label="Marks" value={d.marks} onChange={(e) => setD({ ...d, marks: e.target.value })} /></label>
          {!["short", "long", "file"].includes(d.kind) && <label className="flex items-center gap-1">Minus if wrong<Input className="h-8 w-14" aria-label="Negative marks" value={d.negative} onChange={(e) => setD({ ...d, negative: e.target.value })} /></label>}
        </div>
        <Textarea rows={2} aria-label="Question" placeholder="Question" value={d.prompt} onChange={(e) => setD({ ...d, prompt: e.target.value })} />
        {choice && <Textarea rows={3} aria-label="Choices" placeholder={"Choices, one per line"} value={d.options} onChange={(e) => setD({ ...d, options: e.target.value })} />}
        {!["short", "long", "file"].includes(d.kind) && (d.kind === "text"
          ? <Textarea rows={2} aria-label="Accepted answers" placeholder="Accepted answers, one per line" value={d.correct} onChange={(e) => setD({ ...d, correct: e.target.value })} />
          : <Input className="h-8 w-72" aria-label="Correct answer" placeholder={choice ? (d.kind === "multi" ? "Correct choice numbers, like 1, 3" : "Correct choice number, like 2") : d.kind === "truefalse" ? "true or false" : "The number"} value={d.correct} onChange={(e) => setD({ ...d, correct: e.target.value })} />)}
        {["short", "long", "file"].includes(d.kind) && <p className="text-ink-500">Marked by hand after the test.</p>}
        <div className="flex items-center gap-2"><Button size="sm" disabled={pending || !d.prompt.trim()} onClick={add}>Add to the bank</Button><Note m={msg} /></div>
      </CardBody></Card>
      <Card><CardHeader title={`Questions${rows ? ` (${rows.length})` : ""}`} /><CardBody className="space-y-2">
        {rows === undefined ? <p className="text-ink-500">Loading…</p> : !rows?.length ? <p className="text-ink-500">No questions yet.</p> : <>
          <Filters rows={rows} f={f} setF={setF} />
          <table className="w-full"><tbody>{rows.filter((r) => match(r, f)).map((r) => (
            <tr key={r.id} className="border-t border-hair">
              <td className="py-1.5 pr-2">{r.prompt}<span className="block text-[12px] text-ink-500">{BANK_KIND[r.kind] ?? r.kind} · {Number(r.marks)} mark{Number(r.marks) === 1 ? "" : "s"}{r.topic ? ` · ${r.topic}` : ""}{r.difficulty ? ` · ${r.difficulty}` : ""}{r.used ? ` · used in ${r.used} test${r.used === 1 ? "" : "s"}` : ""}</span></td>
              <td className="py-1.5 text-right"><button type="button" className="text-[12px] text-[#0F6CBD] hover:underline" disabled={pending} onClick={() => start(async () => { const x = await bankArchive(r.id, !r.archived); setMsg(x.ok ? { ok: true, text: x.message ?? "" } : { ok: false, text: x.error }); load(); })}>{r.archived ? "Bring back" : "Put away"}</button></td>
            </tr>))}</tbody></table></>}
      </CardBody></Card>
    </div>);
}
