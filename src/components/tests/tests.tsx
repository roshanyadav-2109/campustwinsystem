"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { saveTest, publishTest, startTest, saveAnswer, submitTest, markShort, reviewAttempt, testAdvance, reportLeave, testSummary, copyTest, signTestImage,
  type QuestionIn, type TestIn, type Kind, type Started, type TakeQ, type Summary } from "@/app/dashboard/tests/actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const KIND: Record<Kind, string> = { single: "Multiple choice", multi: "Checkboxes", dropdown: "Dropdown", truefalse: "True or false", number: "Number", text: "Short answer (checked automatically)", short: "Paragraph (you mark it)" };
const CHOICE = (k: Kind) => k === "single" || k === "multi" || k === "dropdown";
// datetime-local (India time) <-> ISO
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : "");
const num = (v: string) => (v.trim() === "" ? null : Number(v));

export type Pair = { section_id: number; subject_id: number; label: string; subject: string };
type QDraft = { key: number; kind: Kind; prompt: string; options: string[]; correct: number[]; tf: boolean; num: string; tol: string; accepted: string; marks: string; negative: string;
  hint: string; feedback: string; required: boolean; section: boolean; section_title: string; section_note: string; image_url: string; more: boolean };
let seq = 1;
const blankQ = (kind: Kind = "single"): QDraft => ({ key: seq++, kind, prompt: "", options: ["", ""], correct: [], tf: true, num: "", tol: "0", accepted: "", marks: "1", negative: "0",
  hint: "", feedback: "", required: false, section: false, section_title: "", section_note: "", image_url: "", more: false });
type Initial = TestIn & { id: number; locked: boolean; published: boolean };

function fromSaved(q: QuestionIn): QDraft {
  const b = blankQ(q.kind);
  return { ...b, prompt: q.prompt, options: CHOICE(q.kind) ? [...(q.options ?? [])] : ["", ""],
    correct: q.kind === "single" || q.kind === "dropdown" ? [Number(q.answer)] : q.kind === "multi" ? (q.answer as number[]) : [],
    tf: q.kind === "truefalse" ? Boolean(q.answer) : true, num: q.kind === "number" ? String((q.answer as { value: number }).value) : "", tol: q.kind === "number" ? String((q.answer as { tolerance?: number }).tolerance ?? 0) : "0",
    accepted: q.kind === "text" ? ((q.answer as string[]) ?? []).join("\n") : "", marks: String(q.marks), negative: String(q.negative ?? 0),
    hint: q.hint ?? "", feedback: q.feedback ?? "", required: !!q.required, section: !!(q.section_title || q.section_note), section_title: q.section_title ?? "", section_note: q.section_note ?? "", image_url: q.image_url ?? "",
    more: !!(q.hint || q.feedback) };
}

// The teacher's builder, laid out like a form: a card per question, settings in groups.
export function TestBuilder({ pairs, initial }: { pairs: Pair[]; initial?: Initial | null }) {
  const subjects = [...new Map(pairs.map((p) => [p.subject_id, p.subject])).entries()];
  const now = new Date();
  const [f, setF] = useState({
    subject_id: initial?.subject_id ?? subjects[0]?.[0] ?? 0, section_ids: initial?.section_ids ?? [] as number[], title: initial?.title ?? "", instructions: initial?.instructions ?? "",
    opens: initial ? toLocal(initial.opens_at) : toLocal(now.toISOString()), closes: initial ? toLocal(initial.closes_at) : toLocal(new Date(now.getTime() + 7 * 86400000).toISOString()),
    minutes: String(initial?.minutes ?? 30), attempts: String(initial?.attempts ?? 1), shuffle: initial?.shuffle ?? false, show_answers: initial?.show_answers ?? "after_close",
    shuffle_options: initial?.shuffle_options ?? false, one_per_page: initial?.one_per_page ?? false, no_back: initial?.no_back ?? false, access_code: initial?.access_code ?? "",
    max_leaves: initial?.max_leaves != null ? String(initial.max_leaves) : "", pass_marks: initial?.pass_marks != null ? String(Number(initial.pass_marks)) : "",
    pick_count: initial?.pick_count != null ? String(initial.pick_count) : "", done_message: initial?.done_message ?? "",
  });
  const [qs, setQs] = useState<QDraft[]>(initial?.questions?.length ? initial.questions.map(fromSaved) : [blankQ()]);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState<number | null>(null);
  const router = useRouter();
  const sections = pairs.filter((p) => p.subject_id === f.subject_id);
  const locked = initial?.locked ?? false;
  const setQ = (k: number, patch: Partial<QDraft>) => setQs((all) => all.map((q) => (q.key === k ? { ...q, ...patch } : q)));
  const move = (i: number, d: number) => setQs((all) => { const a = [...all]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; });
  const total = qs.reduce((n, q) => n + (Number(q.marks) || 0), 0);
  const build = (): QuestionIn[] => qs.map((q) => {
    const opts = q.options.map((x) => x.trim());
    // drop empty choices, renumbering the correct ones
    const keep = opts.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    const remap = (i: number) => keep.indexOf(i);
    return {
      kind: q.kind, prompt: q.prompt, options: CHOICE(q.kind) ? keep.map((i) => opts[i]) : [],
      answer: q.kind === "single" || q.kind === "dropdown" ? (q.correct.length && remap(q.correct[0]) >= 0 ? remap(q.correct[0]) : null)
        : q.kind === "multi" ? q.correct.map(remap).filter((i) => i >= 0)
        : q.kind === "truefalse" ? q.tf : q.kind === "number" ? { value: Number(q.num), tolerance: Number(q.tol) || 0 }
        : q.kind === "text" ? q.accepted.split("\n").map((x) => x.trim()).filter(Boolean) : null,
      marks: Number(q.marks) || 1, negative: Number(q.negative) || 0, hint: q.hint, feedback: q.feedback, required: q.required,
      section_title: q.section ? q.section_title : null, section_note: q.section ? q.section_note : null, image_url: q.image_url || null,
    };
  });
  const upload = async (k: number, file: File) => {
    setUploading(k);
    try {
      const t = await signTestImage(file.type, file.size);
      if (!t.ok) { setMsg({ ok: false, text: t.error }); return; }
      const put = await fetch(t.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) { setMsg({ ok: false, text: "The picture did not upload." }); return; }
      setQ(k, { image_url: t.url });
    } finally { setUploading(null); }
  };
  const save = () => start(async () => {
    const badNum = qs.findIndex((q) => q.kind === "number" && (q.num.trim() === "" || !Number.isFinite(Number(q.num)) || !Number.isFinite(Number(q.tol || "0"))));
    if (badNum >= 0) { setMsg({ ok: false, text: `Question ${badNum + 1}: the answer and the give-or-take must be plain numbers (like 3.14 or 1000).` }); return; }
    const r = await saveTest(initial?.id ?? null, { subject_id: f.subject_id, section_ids: f.section_ids, title: f.title, instructions: f.instructions, opens_at: fromLocal(f.opens), closes_at: fromLocal(f.closes),
      minutes: Number(f.minutes), attempts: Number(f.attempts) || 1, shuffle: f.shuffle, show_answers: f.show_answers, questions: build(),
      shuffle_options: f.shuffle_options, one_per_page: f.one_per_page, no_back: f.one_per_page && f.no_back, access_code: f.access_code.trim() || null,
      max_leaves: num(f.max_leaves), pass_marks: num(f.pass_marks), pick_count: num(f.pick_count), done_message: f.done_message });
    setMsg(r.ok ? { ok: true, text: `${r.message}${initial?.published ? "" : " Publish it when ready."}` } : { ok: false, text: r.error });
    if (r.ok && !initial) router.push(`/dashboard/tests?edit=${r.data}`); else if (r.ok) router.refresh();
  });
  const chk = (label: string, key: "shuffle" | "shuffle_options" | "one_per_page" | "no_back", disabled = false) => (
    <label className={`flex items-center gap-1.5 ${disabled ? "text-ink-500" : ""}`}><input type="checkbox" disabled={disabled} checked={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.checked })} />{label}</label>);
  return (
    <div className="mx-auto max-w-3xl space-y-3 text-[13px]">
      <Card className="border-t-4 border-t-[#0F6CBD]">
        <CardBody className="space-y-2">
          <Input className="h-11 border-0 border-b border-hair px-0 text-[22px] font-semibold shadow-none focus:ring-0" aria-label="Test title" placeholder="Untitled test" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <Textarea className="border-0 border-b border-hair px-0 shadow-none focus:ring-0" rows={2} aria-label="Instructions" placeholder="Instructions for students (optional)" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
          <p className="text-[12px] text-ink-500">{qs.length} question{qs.length === 1 ? "" : "s"} · {total} marks{f.pick_count ? ` · each student gets ${f.pick_count} at random` : ""}</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Who and when" />
        <CardBody className="space-y-3">
          <label className="block">Subject<Select className="mt-1" aria-label="Test subject" value={f.subject_id} onChange={(e) => setF({ ...f, subject_id: Number(e.target.value), section_ids: [] })}>{subjects.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></label>
          <div className="flex flex-wrap gap-x-4 gap-y-1"><span className="text-ink-700">Sections:</span>{sections.map((s) => (
            <label key={s.section_id} className="flex items-center gap-1"><input type="checkbox" checked={f.section_ids.includes(s.section_id)} onChange={(e) => setF({ ...f, section_ids: e.target.checked ? [...f.section_ids, s.section_id] : f.section_ids.filter((x) => x !== s.section_id) })} />{s.label}</label>))}</div>
          <div className="grid gap-3 sm:grid-cols-4">
            <label>Opens<Input type="datetime-local" className="mt-1" aria-label="Opens at" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></label>
            <label>Closes<Input type="datetime-local" className="mt-1" aria-label="Closes at" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></label>
            <label>Timer (minutes)<Input className="mt-1" inputMode="numeric" aria-label="Time limit in minutes" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></label>
            <label>Attempts<Input className="mt-1" inputMode="numeric" aria-label="Attempts allowed" value={f.attempts} onChange={(e) => setF({ ...f, attempts: e.target.value })} /></label>
          </div>
          <p className="text-[12px] text-ink-500">The timer starts when a student opens the test and submits it by itself when time is up (or when the test closes, if sooner).</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Exam settings" />
        <CardBody className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {chk("Shuffle the questions for each student", "shuffle")}
          {chk("Shuffle the choices in each question", "shuffle_options")}
          {chk("One question at a time, with a question palette", "one_per_page")}
          {chk("No going back to earlier questions", "no_back", !f.one_per_page)}
          <label className="flex items-center gap-2">Give each student<Input className="h-8 w-16" inputMode="numeric" aria-label="Questions picked for each student" placeholder="all" value={f.pick_count} onChange={(e) => setF({ ...f, pick_count: e.target.value })} />questions picked at random</label>
          <label className="flex items-center gap-2">Access code<Input className="h-8 w-32" aria-label="Access code" placeholder="none" value={f.access_code} onChange={(e) => setF({ ...f, access_code: e.target.value })} /></label>
          <label className="flex items-center gap-2">Submit if the student leaves the test page more than<Input className="h-8 w-14" inputMode="numeric" aria-label="Times the student may leave the page" placeholder="-" value={f.max_leaves} onChange={(e) => setF({ ...f, max_leaves: e.target.value })} />times</label>
          <label className="flex items-center gap-2">Pass mark<Input className="h-8 w-16" inputMode="decimal" aria-label="Pass mark" placeholder="none" value={f.pass_marks} onChange={(e) => setF({ ...f, pass_marks: e.target.value })} />of {f.pick_count ? "the marks given" : total}</label>
          <label className="flex items-center gap-2 sm:col-span-2">Correct answers shown<Select className="h-8" aria-label="When answers are shown" value={f.show_answers} onChange={(e) => setF({ ...f, show_answers: e.target.value })}>
            <option value="after_close">after the test closes</option><option value="after_submit">right after submitting</option><option value="never">never</option></Select></label>
          <label className="block sm:col-span-2">Message after submitting (optional)<Input className="mt-1" aria-label="Message after submitting" placeholder="For example: Results will be discussed in Friday's class." value={f.done_message} onChange={(e) => setF({ ...f, done_message: e.target.value })} /></label>
          <p className="text-[12px] text-ink-500 sm:col-span-2">Every time a student switches to another tab or app is counted and shown in the results. Copying and right-click are blocked on the test page.</p>
        </CardBody>
      </Card>

      {locked && <p className="rounded-sm border border-hair bg-panel px-3 py-2 text-ink-700">Students have started this test, so its questions can no longer change. You can still change the timing, sections and settings.</p>}
      {qs.map((q, i) => (
        <div key={q.key} className="space-y-2">
          {q.section && <Card className="border-l-4 border-l-[#0F6CBD]"><CardBody className="space-y-1">
            <Input className="h-9 text-[15px] font-semibold" aria-label={`Section title before question ${i + 1}`} disabled={locked} placeholder="Section title (for example: Part A)" value={q.section_title} onChange={(e) => setQ(q.key, { section_title: e.target.value })} />
            <Input className="h-8" aria-label={`Section description before question ${i + 1}`} disabled={locked} placeholder="Description (optional)" value={q.section_note} onChange={(e) => setQ(q.key, { section_note: e.target.value })} />
          </CardBody></Card>}
          <Card>
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-start gap-2">
                <span className="mt-2 w-6 text-ink-500 tabular">{i + 1}.</span>
                <Textarea className="min-w-[14rem] flex-1" rows={2} aria-label={`Question ${i + 1} text`} disabled={locked} placeholder="Question" value={q.prompt} onChange={(e) => setQ(q.key, { prompt: e.target.value })} />
                <Select className="h-9 w-56" aria-label={`Question ${i + 1} kind`} disabled={locked} value={q.kind} onChange={(e) => setQ(q.key, { kind: e.target.value as Kind, correct: [] })}>{(Object.keys(KIND) as Kind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select>
              </div>
              <div className="ml-8 space-y-2">
                {q.image_url ? <div className="flex items-start gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={q.image_url} alt={`Picture for question ${i + 1}`} className="max-h-48 rounded-sm border border-hair" />
                  {!locked && <button type="button" className="text-[12px] text-ink-500 hover:text-down" onClick={() => setQ(q.key, { image_url: "" })}>remove picture</button>}</div>
                  : !locked && <label className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[#0F6CBD] hover:underline">{uploading === q.key ? "Uploading…" : "Add a picture"}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" aria-label={`Picture for question ${i + 1}`} onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(q.key, file); e.target.value = ""; }} /></label>}
                {CHOICE(q.kind) && <div className="space-y-1.5">
                  {q.options.map((o, k) => (
                    <div key={k} className="flex items-center gap-2">
                      <input type={q.kind === "multi" ? "checkbox" : "radio"} name={`correct-${q.key}`} disabled={locked} aria-label={`Choice ${k + 1} is correct`} title="Correct answer" checked={q.correct.includes(k)}
                        onChange={(e) => setQ(q.key, { correct: q.kind === "multi" ? (e.target.checked ? [...q.correct, k] : q.correct.filter((x) => x !== k)) : [k] })} />
                      <Input className={`h-8 flex-1 ${q.correct.includes(k) ? "border-up" : ""}`} aria-label={`Question ${i + 1} choice ${k + 1}`} disabled={locked} placeholder={`Choice ${k + 1}`} value={o}
                        onChange={(e) => setQ(q.key, { options: q.options.map((x, j) => (j === k ? e.target.value : x)) })}
                        onKeyDown={(e) => { if (e.key === "Enter" && !locked) { e.preventDefault(); setQ(q.key, { options: [...q.options.slice(0, k + 1), "", ...q.options.slice(k + 1)], correct: q.correct.map((c) => (c > k ? c + 1 : c)) }); } }}
                        onPaste={(e) => { const t = e.clipboardData.getData("text"); if (t.includes("\n") && !locked) { e.preventDefault(); const lines = t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); setQ(q.key, { options: [...q.options.slice(0, k), ...lines, ...q.options.slice(k + 1)], correct: [] }); } }} />
                      {!locked && q.options.length > 2 && <button type="button" aria-label={`Remove choice ${k + 1}`} className="px-1 text-ink-500 hover:text-down" onClick={() => setQ(q.key, { options: q.options.filter((_, j) => j !== k), correct: q.correct.filter((c) => c !== k).map((c) => (c > k ? c - 1 : c)) })}>×</button>}
                    </div>))}
                  {!locked && <button type="button" className="text-[12px] text-[#0F6CBD] hover:underline" onClick={() => setQ(q.key, { options: [...q.options, ""] })}>Add a choice</button>}
                  <p className="text-[12px] text-ink-500">Tick the correct {q.kind === "multi" ? "choices" : "choice"}. Paste a list to add several choices at once.</p>
                </div>}
                {q.kind === "truefalse" && <label className="flex items-center gap-2">Correct answer<Select className="h-8 w-28" aria-label={`Question ${i + 1} correct answer`} disabled={locked} value={q.tf ? "true" : "false"} onChange={(e) => setQ(q.key, { tf: e.target.value === "true" })}><option value="true">True</option><option value="false">False</option></Select></label>}
                {q.kind === "number" && <div className="flex flex-wrap gap-3"><label className="flex items-center gap-1">Answer<Input className="h-8 w-28" aria-label={`Question ${i + 1} answer`} disabled={locked} value={q.num} onChange={(e) => setQ(q.key, { num: e.target.value })} /></label>
                  <label className="flex items-center gap-1">give or take<Input className="h-8 w-20" aria-label={`Question ${i + 1} tolerance`} disabled={locked} value={q.tol} onChange={(e) => setQ(q.key, { tol: e.target.value })} /></label></div>}
                {q.kind === "text" && <label className="block">Accepted answers, one per line (capitals and extra spaces do not matter)<Textarea className="mt-1" rows={2} aria-label={`Question ${i + 1} accepted answers`} disabled={locked} placeholder={"Tagore\nRabindranath Tagore"} value={q.accepted} onChange={(e) => setQ(q.key, { accepted: e.target.value })} /></label>}
                {q.kind === "short" && <p className="text-ink-500">Students write an answer; you mark it after the test.</p>}
                {q.more && <div className="grid gap-2 sm:grid-cols-2">
                  <label>Help text under the question<Input className="mt-1 h-8" aria-label={`Question ${i + 1} help text`} disabled={locked} value={q.hint} onChange={(e) => setQ(q.key, { hint: e.target.value })} /></label>
                  <label>Feedback shown with the answer<Input className="mt-1 h-8" aria-label={`Question ${i + 1} feedback`} disabled={locked} placeholder="Why this is the answer" value={q.feedback} onChange={(e) => setQ(q.key, { feedback: e.target.value })} /></label>
                </div>}
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t border-hair pt-2">
                <label className="flex items-center gap-1">Marks<Input className="h-8 w-14" aria-label={`Question ${i + 1} marks`} disabled={locked} value={q.marks} onChange={(e) => setQ(q.key, { marks: e.target.value })} /></label>
                {q.kind !== "short" && <label className="flex items-center gap-1">Minus if wrong<Input className="h-8 w-14" aria-label={`Question ${i + 1} negative marks`} disabled={locked} value={q.negative} onChange={(e) => setQ(q.key, { negative: e.target.value })} /></label>}
                <label className="flex items-center gap-1"><input type="checkbox" disabled={locked} checked={q.required} onChange={(e) => setQ(q.key, { required: e.target.checked })} />Required</label>
                <span className="ml-auto flex flex-wrap items-center gap-2 text-[12px]">
                  <button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => setQ(q.key, { more: !q.more })}>{q.more ? "Less" : "Help text, feedback"}</button>
                  {!locked && <>
                    <button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => setQ(q.key, { section: !q.section })}>{q.section ? "No section here" : "Start a section"}</button>
                    <button type="button" aria-label={`Move question ${i + 1} up`} className="px-1 text-ink-700 disabled:text-ink-300" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button type="button" aria-label={`Move question ${i + 1} down`} className="px-1 text-ink-700 disabled:text-ink-300" disabled={i === qs.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button type="button" className="text-ink-700 hover:underline" onClick={() => setQs((all) => [...all.slice(0, i + 1), { ...q, key: seq++, section: false }, ...all.slice(i + 1)])}>Duplicate</button>
                    {qs.length > 1 && <button type="button" className="text-ink-500 hover:text-down" onClick={() => setQs((all) => all.filter((x) => x.key !== q.key))}>Delete</button>}
                  </>}
                </span>
              </div>
            </CardBody>
          </Card>
        </div>))}
      <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 border-t border-hair bg-white/95 py-2">
        {!locked && <Button size="sm" variant="ghost" onClick={() => setQs([...qs, blankQ(qs[qs.length - 1]?.kind ?? "single")])}>Add a question</Button>}
        <Button disabled={pending || uploading !== null} onClick={save}>Save the test</Button>
        {initial && <Button variant="subtle" disabled={pending} onClick={() => start(async () => { const r = await publishTest(initial.id, !initial.published); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>{initial.published ? "Hide from students" : "Publish to students"}</Button>}
        {initial && <Button variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await copyTest(initial.id); if (r.ok) router.push(`/dashboard/tests?edit=${r.data}`); else setMsg({ ok: false, text: r.error }); })}>Make a copy</Button>}
        <span className="self-center"><Note m={msg} /></span>
      </div>
    </div>
  );
}

// The student takes the test: the server keeps the time; each answer is saved as it is chosen.
export function TakeTest({ testId, needsCode = false }: { testId: number; needsCode?: boolean }) {
  const [t, setT] = useState<Started | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [askCode, setAskCode] = useState(needsCode);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [left, setLeft] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState<{ score: number; to_mark: number } | null>(null);
  const [cur, setCur] = useState(0);
  const [floor, setFloor] = useState(0);                     // with no going back: the first question still open
  const [review, setReview] = useState<Set<number>>(new Set());
  const [leaves, setLeaves] = useState(0);
  const [pending, start] = useTransition();
  const submitted = useRef(false);
  const skew = useRef(0);                                  // server time minus this device's time
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const inflight = useRef(new Set<Promise<unknown>>());
  const latest = useRef(new Map<number, unknown>());
  const open = (c?: string) => start(async () => {
    const r = await startTest(testId, c);
    if (!r.ok) { if (/access code/i.test(r.error)) { setAskCode(true); setErr(c ? r.error : null); } else setErr(r.error); return; }
    skew.current = new Date(r.data.now ?? Date.now()).getTime() - Date.now();
    setAnswers(r.data.answers ?? {}); setLeaves(r.data.leaves ?? 0); setAskCode(false); setErr(null);
    const p = Math.max(0, (r.data.pos ?? 1) - 1); setCur(r.data.one_per_page ? p : 0); setFloor(r.data.no_back ? p : 0);
    try { setReview(new Set(JSON.parse(localStorage.getItem(`ct-review-${r.data.attempt}`) ?? "[]") as number[])); } catch { /* none kept */ }
    setT(r.data);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!needsCode) open(); }, [testId]);
  const attempt = t?.attempt ?? 0;
  const send = (qid: number, v: unknown) => {
    const pr: Promise<boolean> = saveAnswer(attempt, qid, v).then((r) => { if (!r.ok) setMsg({ ok: false, text: r.error }); return r.ok; },
      () => { setMsg({ ok: false, text: "No connection: the answer was not saved. Try again." }); return false; });
    inflight.current.add(pr); void pr.finally(() => inflight.current.delete(pr)); return pr;
  };
  const flush = async (): Promise<boolean> => {
    for (const [qid, h] of timers.current) { clearTimeout(h); send(qid, latest.current.get(qid)); }
    timers.current.clear();
    const rs = await Promise.all([...inflight.current] as Promise<boolean>[]);
    return rs.every(Boolean);
  };
  const submit = () => {
    if (submitted.current || !attempt) return;
    submitted.current = true;
    start(async () => {
      try { await flush(); const r = await submitTest(attempt); if (r.ok) setDone(r.data); else { submitted.current = false; setMsg({ ok: false, text: r.error }); } }
      catch { submitted.current = false; setMsg({ ok: false, text: "No connection: not submitted yet. Try again." }); }
    });
  };
  useEffect(() => {
    if (!t) return;
    const end = new Date(t.deadline).getTime();
    const tick = () => { const s = Math.max(0, Math.round((end - (Date.now() + skew.current)) / 1000)); setLeft(s); if (s <= 5 && timers.current.size) void flush(); if (s === 0) submit(); };
    tick(); const h = setInterval(tick, 1000); return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  // leaving the page (another tab or app) is counted; past the teacher's limit the test is submitted
  useEffect(() => {
    if (!t || done) return;
    const onHide = () => {
      if (document.visibilityState !== "hidden" || submitted.current) return;
      // typed answers are saved first, so a submit on the limit keeps them
      void flush().catch(() => false).then(() => reportLeave(t.attempt)).then((r) => {
        if (!r.ok) return;
        setLeaves(r.data.leaves);
        if (r.data.submitted) { submitted.current = true; void submitTest(t.attempt).then((x) => { if (x.ok) setDone(x.data); }, () => setMsg({ ok: false, text: "The test was submitted. Reload to see the score." })); }
      });
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flush reads refs and the attempt, which changes with t
  }, [t, done]);
  const put = (qid: number, v: unknown) => { setAnswers((a) => ({ ...a, [qid]: v })); send(qid, v); };
  // typed answers: saved shortly after typing stops (and flushed before moving on or submitting)
  const type = (qid: number, v: unknown) => { setAnswers((a) => ({ ...a, [qid]: v })); latest.current.set(qid, v); const old = timers.current.get(qid); if (old) clearTimeout(old); timers.current.set(qid, setTimeout(() => { timers.current.delete(qid); send(qid, v); }, 800)); };
  const has = (qid: number) => { const v = answers[qid]; return v != null && v !== "" && !(Array.isArray(v) && v.length === 0); };
  const flag = (qid: number) => { const n = new Set(review); if (n.has(qid)) n.delete(qid); else n.add(qid); setReview(n); try { localStorage.setItem(`ct-review-${attempt}`, JSON.stringify([...n])); } catch { /* fine */ } };
  const go = (i: number) => start(async () => {
    if (!t) return;
    const saved = await flush();
    if (t.no_back) {
      // one question further at a time; the server then hands out the next question
      if (!saved) return;
      const r = await testAdvance(attempt, cur + 2); if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      const n = await startTest(testId); if (!n.ok) { setMsg({ ok: false, text: n.error }); return; }
      setT(n.data); setFloor(cur + 1); setCur(cur + 1); return;
    }
    if (t.one_per_page) void testAdvance(attempt, i + 1);   // to come back to the furthest question after a reload
    setCur(i);
    if (!t.one_per_page) document.getElementById(`q-${t.questions[i].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  if (askCode && !t) return (
    <Card><CardBody className="space-y-2 text-[14px]">
      <p className="font-medium text-ink-900">This test needs the access code from your teacher.</p>
      <div className="flex gap-2"><Input className="w-48" aria-label="Access code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && code.trim()) open(code); }} />
        <Button disabled={pending || !code.trim()} onClick={() => open(code)}>Start the test</Button></div>
      {err && <p role="alert" className="text-[13px] text-down">{err}</p>}
      <Link href="/dashboard/tests" className="text-[13px] text-[#0F6CBD] underline">Back</Link>
    </CardBody></Card>);
  if (err && !t) return <p role="alert" className="text-[13px] text-down">{err} <Link href="/dashboard/tests" className="text-[#0F6CBD] underline">Back</Link></p>;
  if (!t) return <p className="text-[13px] text-ink-500">Opening the test…</p>;
  if (done) return (
    <Card><CardBody className="space-y-2 text-[14px]"><p className="font-semibold text-ink-900">Submitted.</p>
      {t.done_message && <p className="text-ink-700">{t.done_message}</p>}
      <p>Score so far: {Number(done.score)} of {Number(t.total)}{done.to_mark ? ` (${done.to_mark} written answer${done.to_mark === 1 ? "" : "s"} still to be marked by the teacher)` : ""}.</p>
      <Link href="/dashboard/tests" className="text-[#0F6CBD] underline">Back to tests</Link></CardBody></Card>);

  const qsAll = t.questions;
  const count = t.count ?? qsAll.length;
  const answered = qsAll.filter((q) => has(q.id)).length;
  const missing = qsAll.filter((q) => q.required && !has(q.id));
  const shown = t.one_per_page ? [qsAll[cur]] : qsAll;
  const askSubmit = () => {
    const unanswered = count - answered;
    const text = missing.length ? `Required question${missing.length === 1 ? "" : "s"} not answered: ${missing.map((q) => qsAll.indexOf(q) + 1).join(", ")}. Submit anyway?`
      : unanswered ? `${unanswered} question${unanswered === 1 ? " is" : "s are"} not answered. Submit the test? You can't change answers afterwards.` : "Submit the test? You can't change answers afterwards.";
    if (confirm(text)) submit();
  };
  return (
    <div className="space-y-3 text-[14px]" onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <div className="sticky top-0 z-10 space-y-2 rounded-sm border border-hair bg-white px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b>{t.title}</b>
          <span className="flex items-center gap-3 text-[13px]"><span className="text-ink-500">{answered} of {count} answered</span>
            <span className={`tabular font-semibold ${left < 60 ? "text-down" : "text-ink-900"}`} aria-live="off">Time left {Math.floor(left / 3600) ? `${Math.floor(left / 3600)}:` : ""}{String(Math.floor((left % 3600) / 60)).padStart(Math.floor(left / 3600) ? 2 : 1, "0")}:{String(left % 60).padStart(2, "0")}</span></span>
        </div>
        <div className="flex flex-wrap gap-1" role="navigation" aria-label="Question palette">{Array.from({ length: count }, (_, i) => {
          const q = qsAll[i]; const on = !!q && has(q.id); const rv = !!q && review.has(q.id);
          return (
            <button key={i} type="button" disabled={pending || !q || t.no_back} onClick={() => go(i)} aria-label={`Question ${i + 1}${on ? ", answered" : ""}${rv ? ", marked for review" : ""}`}
              className={`h-7 w-7 rounded-sm border text-[12px] tabular ${t.one_per_page && i === cur ? "ring-2 ring-ink-900" : ""} ${t.no_back && i < floor ? "opacity-50" : ""} ${rv ? "border-[#B86E00] bg-[#FFF4CE] text-[#7A4A00]" : on ? "border-[#0F6CBD] bg-[#0F6CBD] text-white" : "border-hair bg-white text-ink-700"}`}>{i + 1}</button>);
        })}</div>
        <p className="text-[11px] text-ink-500"><span className="mr-2 inline-block h-2 w-2 bg-[#0F6CBD]" />answered <span className="mx-2 inline-block h-2 w-2 border border-[#B86E00] bg-[#FFF4CE]" />marked for review{t.no_back ? " · earlier questions cannot be reopened" : ""}</p>
      </div>
      {leaves > 0 && <p role="alert" className="rounded-sm border border-[#B86E00] bg-[#FFF4CE] px-3 py-2 text-[13px] text-[#7A4A00]">You left the test page {leaves} time{leaves === 1 ? "" : "s"}{t.max_leaves ? `; after ${t.max_leaves} the test is submitted` : ""}. Your teacher can see this.</p>}
      {t.instructions && (cur === 0 || !t.one_per_page) && <p className="text-[13px] text-ink-700">{t.instructions}</p>}
      <Note m={msg} />
      {shown.map((x) => { const i = qsAll.indexOf(x); return (
        <div key={x.id} id={`q-${x.id}`} className="space-y-2">
          {x.section_title && <div className="rounded-sm border-l-4 border-[#0F6CBD] bg-[#EBF3FC] px-3 py-2"><p className="font-semibold text-ink-900">{x.section_title}</p>{x.section_note && <p className="text-[13px] text-ink-700">{x.section_note}</p>}</div>}
          <Card><CardBody className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <p className="select-none font-medium text-ink-900">{i + 1}. {x.prompt}{x.required && <span className="text-down" aria-label="required"> *</span>} <span className="text-[12px] font-normal text-ink-500">({Number(x.marks)} mark{Number(x.marks) === 1 ? "" : "s"}{Number(x.negative) ? `, minus ${Number(x.negative)} if wrong` : ""})</span></p>
              <button type="button" className={`shrink-0 text-[12px] ${review.has(x.id) ? "font-medium text-[#7A4A00]" : "text-ink-500"} hover:underline`} onClick={() => flag(x.id)}>{review.has(x.id) ? "Marked for review" : "Mark for review"}</button>
            </div>
            {x.hint && <p className="text-[12px] text-ink-500">{x.hint}</p>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {x.image_url && <img src={x.image_url} alt={`Picture for question ${i + 1}`} className="max-h-72 rounded-sm border border-hair" draggable={false} />}
            <Answer q={x} i={i} value={answers[x.id]} put={put} type={type} />
            {has(x.id) && x.kind !== "short" && x.kind !== "text" && x.kind !== "number" && <button type="button" className="text-[12px] text-ink-500 hover:underline" onClick={() => put(x.id, null)}>Clear my answer</button>}
          </CardBody></Card>
        </div>); })}
      <div className="flex flex-wrap gap-2">
        {t.one_per_page && cur > 0 && !t.no_back && <Button variant="ghost" disabled={pending} onClick={() => go(cur - 1)}>Previous</Button>}
        {t.one_per_page && cur < count - 1 && <Button variant="subtle" disabled={pending} onClick={() => {
          const q = qsAll[cur];
          if (t.no_back && !confirm(`${q?.required && !has(q.id) ? "This question is required and not answered. " : ""}Move on? You cannot come back to this question.`)) return;
          go(cur + 1);
        }}>Next</Button>}
        {(!t.one_per_page || cur === count - 1 || !t.no_back) && <Button disabled={pending} onClick={askSubmit}>Submit the test</Button>}
      </div>
    </div>
  );
}

// one question's answer input, by kind; choices in the order this student was given
function Answer({ q, i, value, put, type }: { q: TakeQ; i: number; value: unknown; put: (id: number, v: unknown) => void; type: (id: number, v: unknown) => void }) {
  const order = q.order ?? q.options.map((_, k) => k);
  if (q.kind === "single") return <div className="space-y-1">{order.map((k) => <label key={k} className="flex items-center gap-2 rounded-sm px-1 py-0.5 hover:bg-panel"><input type="radio" name={`q${q.id}`} checked={value === k} onChange={() => put(q.id, k)} />{q.options[k]}</label>)}</div>;
  if (q.kind === "multi") { const cur = (value as number[] | undefined) ?? []; return <div className="space-y-1">{order.map((k) => <label key={k} className="flex items-center gap-2 rounded-sm px-1 py-0.5 hover:bg-panel"><input type="checkbox" checked={cur.includes(k)} onChange={(e) => put(q.id, e.target.checked ? [...cur, k] : cur.filter((y) => y !== k))} />{q.options[k]}</label>)}</div>; }
  if (q.kind === "dropdown") return <Select className="w-72" aria-label={`Answer to question ${i + 1}`} value={value == null ? "" : String(value)} onChange={(e) => put(q.id, e.target.value === "" ? null : Number(e.target.value))}><option value="">Choose</option>{order.map((k) => <option key={k} value={k}>{q.options[k]}</option>)}</Select>;
  if (q.kind === "truefalse") return <div className="space-y-1">{["True", "False"].map((o) => <label key={o} className="flex items-center gap-2"><input type="radio" name={`q${q.id}`} checked={value === (o === "True")} onChange={() => put(q.id, o === "True")} />{o}</label>)}</div>;
  if (q.kind === "number") return <Input className="w-40" inputMode="decimal" aria-label={`Answer to question ${i + 1}`} defaultValue={value != null ? String(value) : ""} onChange={(e) => { const v = e.target.value.trim(); type(q.id, v === "" || !Number.isFinite(Number(v)) ? null : Number(v)); }} />;
  if (q.kind === "text") return <Input className="w-full max-w-md" maxLength={300} aria-label={`Answer to question ${i + 1}`} placeholder="Your answer" defaultValue={(value as string) ?? ""} onChange={(e) => type(q.id, e.target.value)} />;
  return <Textarea rows={5} aria-label={`Answer to question ${i + 1}`} placeholder="Your answer" defaultValue={(value as string) ?? ""} onChange={(e) => type(q.id, e.target.value)} />;
}

// Results for the teacher, with marking of written answers; also the student's own review.
export function Review({ attemptId, canMark }: { attemptId: number; canMark: boolean }) {
  const [r, setR] = useState<Awaited<ReturnType<typeof reviewAttempt>>>(null);
  const [marks, setMarks] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const load = () => void reviewAttempt(attemptId).then(setR);
  useEffect(load, [attemptId]);
  if (!r) return <p className="text-[13px] text-ink-500">Loading…</p>;
  const show = (q: { kind: string; options: string[] }, v: unknown) => v == null ? "No answer" : q.kind === "single" || q.kind === "dropdown" ? q.options[Number(v)] : q.kind === "multi" ? (v as number[]).map((k) => q.options[k]).join(", ")
    : q.kind === "truefalse" ? (v ? "True" : "False") : q.kind === "number" ? String((v as { value?: number }).value ?? v) : q.kind === "text" && Array.isArray(v) ? (v as string[]).join(" or ") : String(v);
  const passed = r.pass_marks != null && r.score != null && !r.to_mark ? Number(r.score) >= Number(r.pass_marks) : null;
  return (
    <div className="space-y-2 text-[13px]">
      <p className="text-[14px]">Score: <b>{r.score != null ? Number(r.score) : "-"}</b>{r.total != null ? ` of ${Number(r.total)}` : ""}{r.to_mark ? ` · ${r.to_mark} written answer${r.to_mark === 1 ? "" : "s"} to mark` : ""}
        {passed != null && <span className={`ml-2 font-semibold ${passed ? "text-up" : "text-down"}`}>{passed ? "Passed" : "Not passed"} (pass mark {Number(r.pass_marks)})</span>}
        {canMark && r.leaves > 0 && <span className="ml-2 text-[#7A4A00]">· left the test page {r.leaves} time{r.leaves === 1 ? "" : "s"}</span>}</p>
      <Note m={msg} />
      {!r.answers_shown && <p className="text-ink-500">The correct answers are not shown yet (or this test does not show them).</p>}
      {r.questions?.map((q, i) => (
        <div key={q.id} className="rounded-sm border border-hair bg-white p-3">
          <p className="font-medium">{i + 1}. {q.prompt}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {q.image_url && <img src={q.image_url} alt={`Picture for question ${i + 1}`} className="my-1 max-h-48 rounded-sm border border-hair" />}
          <p>Answer given: {show(q, q.given)}</p>
          {q.kind !== "short" && <p className="text-ink-700">Correct: {show(q, q.answer)}</p>}
          {q.feedback && <p className="mt-1 rounded-sm bg-panel px-2 py-1 text-ink-700">{q.feedback}</p>}
          <p className={q.got == null ? "text-ink-500" : Number(q.got) > 0 ? "text-up" : "text-down"}>{q.got == null ? "Not marked yet" : `${Number(q.got)} of ${Number(q.marks)}`}</p>
          {canMark && q.kind === "short" && <div className="mt-1 flex items-center gap-2"><Input className="h-8 w-20" aria-label={`Marks for question ${i + 1}`} value={marks[q.id] ?? (q.got != null ? String(q.got) : "")} onChange={(e) => setMarks({ ...marks, [q.id]: e.target.value })} />
            <span className="text-ink-500">of {Number(q.marks)}</span>
            <Button size="sm" disabled={pending || !(marks[q.id] ?? "").trim() || !Number.isFinite(Number(marks[q.id])) || Number(marks[q.id]) < 0 || Number(marks[q.id]) > Number(q.marks)} onClick={() => start(async () => { const x = await markShort(attemptId, q.id, Number(marks[q.id])); setMsg(x.ok ? { ok: true, text: x.message ?? "" } : { ok: false, text: x.error }); if (x.ok) load(); })}>Save marks</Button></div>}
        </div>))}
    </div>
  );
}

// The summary of responses: the scores, then each question with how the class answered it.
export function TestSummary({ testId }: { testId: number }) {
  const [s, setS] = useState<Summary | null | undefined>(undefined);
  useEffect(() => { void testSummary(testId).then(setS); }, [testId]);
  if (s === undefined) return <p className="text-[13px] text-ink-500">Loading…</p>;
  if (!s || !s.responses) return <p className="text-[13px] text-ink-500">No responses yet.</p>;
  const top = Math.max(...s.scores.map(([, t]) => Number(t) || 0), 1);
  const bands = Array.from({ length: 10 }, (_, b) => s.scores.filter(([sc]) => Math.min(9, Math.floor((Number(sc) / top) * 10)) === b).length);
  const peak = Math.max(...bands, 1);
  const bar = (n: number, of: number, good = false) => (
    <span className="flex items-center gap-2"><span className="h-3 flex-1 rounded-sm bg-panel"><span className={`block h-3 rounded-sm ${good ? "bg-up" : "bg-[#0F6CBD]"}`} style={{ width: `${of ? (100 * n) / of : 0}%` }} /></span><span className="w-16 text-right tabular text-ink-700">{n} ({of ? Math.round((100 * n) / of) : 0}%)</span></span>);
  return (
    <div className="space-y-3 text-[13px]">
      <Card><CardBody className="space-y-3">
        <div className="flex flex-wrap gap-6">
          {[["Responses", s.responses], ["Average", s.average], ["Highest", s.highest], ["Lowest", s.lowest], ...(s.pass_marks != null ? [["Passed", `${s.passed ?? 0} of ${s.responses}`]] : [])].map(([l, v]) => (
            <div key={String(l)}><p className="text-[12px] text-ink-500">{l}</p><p className="text-[20px] font-semibold tabular text-ink-900">{v == null ? "-" : typeof v === "number" ? Number(v) : v}</p></div>))}
        </div>
        <div><p className="mb-1 text-[12px] text-ink-500">Scores (share of the marks)</p>
          <div className="flex h-24 items-end gap-1" role="img" aria-label="How the scores are spread">{bands.map((n, b) => (
            <div key={b} className="flex flex-1 flex-col items-center gap-0.5"><span className="text-[10px] tabular text-ink-500">{n || ""}</span><span className="w-full rounded-t-sm bg-[#0F6CBD]" style={{ height: `${(70 * n) / peak}px` }} /><span className="text-[10px] tabular text-ink-500">{b * 10}%</span></div>))}</div></div>
      </CardBody></Card>
      {s.questions.map((q, i) => {
        const correct = (k: number) => (q.kind === "multi" ? ((q.answer as number[]) ?? []).includes(k) : Number(q.answer) === k);
        return (
          <Card key={q.id}><CardBody className="space-y-2">
            <p className="font-medium text-ink-900">{i + 1}. {q.prompt}</p>
            <p className="text-[12px] text-ink-500">{q.answered} of {q.seen} answered · {q.kind === "short" ? `average ${q.average ?? "-"} of ${Number(q.marks)}` : `${q.full} got full marks (${q.seen ? Math.round((100 * q.full) / q.seen) : 0}%)`}</p>
            {q.choices && q.kind !== "truefalse" && <div className="space-y-1">{q.options.map((o, k) => (
              <div key={k} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-2"><span className={correct(k) ? "font-medium text-up" : ""}>{o}{correct(k) ? " ✓" : ""}</span>{bar(q.choices![k] ?? 0, q.seen, correct(k))}</div>))}</div>}
            {q.choices && q.kind === "truefalse" && <div className="space-y-1">{["True", "False"].map((o, k) => (
              <div key={o} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-2"><span className={(q.answer === true) === (k === 0) ? "font-medium text-up" : ""}>{o}</span>{bar(q.choices![k] ?? 0, q.seen, (q.answer === true) === (k === 0))}</div>))}</div>}
            {q.common && q.common.length > 0 && <div><p className="text-[12px] text-ink-500">Most common answers</p><ul className="mt-0.5 space-y-0.5">{q.common.map(([a, n]) => <li key={a} className="flex gap-2"><span className="w-10 text-right tabular text-ink-500">{n}×</span><span>{a}</span></li>)}</ul></div>}
          </CardBody></Card>);
      })}
    </div>
  );
}

// Results as a spreadsheet file (opens in Excel or Google Sheets)
export function ResultsCsv({ title, rows }: { title: string; rows: { student_name: string; section: string | null; attempt_no: number; submitted_at: string | null; score: number | null; to_mark: number; total: number; leaves: number; pass_marks: number | null }[] }) {
  const download = () => {
    // no formulas from names (a cell starting = + - @ would run in a spreadsheet)
    const esc = (v: unknown) => { let x = v == null ? "" : String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const head = ["Student", "Section", "Attempt", "Submitted", "Score", "Out of", "Result", "Written answers to mark", "Left the page"];
    const lines = rows.map((r) => [r.student_name, r.section ?? "", r.attempt_no, r.submitted_at ? new Date(r.submitted_at).toLocaleString("en-IN") : "in progress", r.score ?? "", r.total,
      r.pass_marks != null && r.submitted_at && !r.to_mark ? (Number(r.score) >= Number(r.pass_marks) ? "Pass" : "Not passed") : "", r.to_mark, r.leaves].map(esc).join(","));
    const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${title.replace(/[^\w\- ]+/g, "").trim() || "results"}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return <Button size="sm" variant="ghost" disabled={!rows.length} onClick={download}>Download as a spreadsheet</Button>;
}
