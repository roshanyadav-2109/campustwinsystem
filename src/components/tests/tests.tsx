"use client";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { liveSave, livePing, liveLeave, liveNext } from "@/lib/test-live";
import { setExamRoom } from "@/lib/exam-room";
import { ProctorSettings, rulesFrom, rulesOut, type RulesDraft } from "@/components/proctor/panel";
import { ProctorNotice, ProctorGuard, FileAnswer, AnswerFileLink, enterFullscreen } from "@/components/proctor/proctor";
import { proctorPing, isTakenOver, type ProctorInfo } from "@/components/proctor/live";
import { BankPicker } from "@/components/tests/bank";
import { bankFromTest, type Rules, type BankQ } from "@/app/dashboard/tests/proctor-actions";
import { saveTest, publishTest, startTest, submitTest, markShort, reviewAttempt, testAdvance, testSummary, copyTest, signTestImage,
  setInvigilators, setTestRoom, monitorTest, testEvents, type MonitorRow, type QuestionIn, type TestIn, type Kind, type Started, type TakeQ, type Summary, type Where, type QConfig } from "@/app/dashboard/tests/actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const KIND: Record<Kind, string> = { single: "Multiple choice", multi: "Checkboxes", dropdown: "Dropdown", truefalse: "True or false", number: "Number", text: "Short answer (checked automatically)", short: "Paragraph (you mark it)", long: "Long answer (you mark it)", file: "File upload (you mark it)", scale: "Linear scale", grid: "Multiple-choice grid" };
const CHOICE = (k: Kind) => k === "single" || k === "multi" || k === "dropdown";
// datetime-local (India time) <-> ISO
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : "");
const num = (v: string) => (v.trim() === "" ? null : Number(v));

export type Pair = { section_id: number; subject_id: number; label: string; subject: string };
type QDraft = { key: number; kind: Kind; prompt: string; options: string[]; correct: number[]; tf: boolean; num: string; tol: string; accepted: string; marks: string; negative: string;
  hint: string; feedback: string; required: boolean; section: boolean; section_title: string; section_note: string; image_url: string; more: boolean;
  smin: string; smax: string; low: string; high: string; sAns: string; rows: string; gcorrect: number[]; pool: string; bank_id: number | null };
let seq = 1;
const blankQ = (kind: Kind = "single"): QDraft => ({ key: seq++, kind, prompt: "", options: ["", ""], correct: [], tf: true, num: "", tol: "0", accepted: "", marks: "1", negative: "0",
  hint: "", feedback: "", required: false, section: false, section_title: "", section_note: "", image_url: "", more: false,
  smin: "1", smax: "5", low: "", high: "", sAns: "", rows: "", gcorrect: [], pool: "", bank_id: null });
type Initial = TestIn & { id: number; locked: boolean; published: boolean };

function fromSaved(q: QuestionIn): QDraft {
  const b = blankQ(q.kind);
  return { ...b, prompt: q.prompt, options: CHOICE(q.kind) ? [...(q.options ?? [])] : ["", ""],
    correct: q.answer == null ? [] : q.kind === "single" || q.kind === "dropdown" ? [Number(q.answer)] : q.kind === "multi" ? ((q.answer as number[]) ?? []) : [],
    tf: q.kind === "truefalse" ? Boolean(q.answer) : true, num: q.kind === "number" && q.answer != null ? String((q.answer as { value: number }).value) : "", tol: q.kind === "number" && q.answer != null ? String((q.answer as { tolerance?: number }).tolerance ?? 0) : "0",
    accepted: q.kind === "text" ? ((q.answer as string[]) ?? []).join("\n") : "", marks: String(q.marks), negative: String(q.negative ?? 0),
    hint: q.hint ?? "", feedback: q.feedback ?? "", required: !!q.required, section: !!(q.section_title || q.section_note), section_title: q.section_title ?? "", section_note: q.section_note ?? "", image_url: q.image_url ?? "",
    more: !!(q.hint || q.feedback), pool: q.pool ?? "", bank_id: q.bank_id ?? null,
    ...(q.kind === "scale" ? { smin: String(q.config?.min ?? 1), smax: String(q.config?.max ?? 5), low: q.config?.low ?? "", high: q.config?.high ?? "", sAns: q.answer != null ? String(q.answer) : "" } : {}),
    ...(q.kind === "grid" ? { options: [...(q.options ?? [])], rows: (q.config?.rows ?? []).join("\n"), gcorrect: ((q.answer as number[] | null) ?? []).map(Number) } : {}) };
}

function fromBank(b: BankQ, pool: string): QDraft {
  const d = fromSaved({ kind: b.kind as Kind, prompt: b.prompt, options: b.options ?? [], answer: b.answer, marks: Number(b.marks), negative: Number(b.negative), hint: b.hint, feedback: b.feedback,
    image_url: b.image_url, config: b.config as QConfig });
  return { ...d, pool, bank_id: b.id, more: !!(b.hint || b.feedback) };
}

// The teacher's builder, laid out like a form: a card per question, settings in groups.
// a grid's keys are per row: when rows are added or removed, each key follows its row's text; while a row is being
// retyped (same number of rows) keys stay by position
function gridKeysForRows(before: string, after: string, keys: number[]): number[] {
  const a = before.split("\n").map((x) => x.trim()).filter(Boolean), b = after.split("\n").map((x) => x.trim()).filter(Boolean);
  if (a.length === b.length) return keys;
  return b.map((row) => { const j = a.indexOf(row); return j >= 0 ? keys[j] : (undefined as unknown as number); });
}

export function TestBuilder({ pairs, initial, survey = false, zones = [], staff = [] }: { pairs: Pair[]; initial?: (Initial & { kind?: string; anonymous?: boolean; location_mode?: string; zone_ids?: number[]; invigilators?: number[];
    exam_paper_id?: number | null; pool_picks?: Record<string, number>; room?: boolean }) | null;
  survey?: boolean; zones?: { id: number; name: string; radius_m: number }[]; staff?: { id: number; name: string }[] }) {
  const subjects = [...new Map(pairs.map((p) => [p.subject_id, p.subject])).entries()];
  const now = new Date();
  const [f, setF] = useState({
    subject_id: initial?.subject_id ?? subjects[0]?.[0] ?? 0, section_ids: initial?.section_ids ?? [] as number[], title: initial?.title ?? "", instructions: initial?.instructions ?? "",
    opens: initial ? toLocal(initial.opens_at) : toLocal(now.toISOString()), closes: initial ? toLocal(initial.closes_at) : toLocal(new Date(now.getTime() + 7 * 86400000).toISOString()),
    minutes: String(initial?.minutes ?? 30), attempts: String(initial?.attempts ?? 1), shuffle: initial?.shuffle ?? false, show_answers: initial?.show_answers ?? "after_close",
    shuffle_options: initial?.shuffle_options ?? false, one_per_page: initial?.one_per_page ?? false, no_back: initial?.no_back ?? false, access_code: initial?.access_code ?? "",
    max_leaves: initial?.max_leaves != null ? String(initial.max_leaves) : "", pass_marks: initial?.pass_marks != null ? String(Number(initial.pass_marks)) : "",
    pick_count: initial?.pick_count != null ? String(initial.pick_count) : "", done_message: initial?.done_message ?? "",
    kind: (initial?.kind ?? (survey ? "survey" : "test")) as "test" | "survey", anonymous: initial?.anonymous ?? false,
    location_mode: (initial?.location_mode ?? "off") as "off" | "record" | "inside", zone_ids: initial?.zone_ids ?? [] as number[],
  });
  const isSurvey = f.kind === "survey";
  const [invig, setInvig] = useState<number[]>(initial?.invigilators ?? []);
  const [room, setRoom] = useState(!!initial?.room);   // 0845: the exam room
  const [invQ, setInvQ] = useState("");
  const [qs, setQs] = useState<QDraft[]>(initial?.questions?.length ? initial.questions.map(fromSaved) : [blankQ()]);
  const [rules, setRules] = useState<RulesDraft>(rulesFrom(initial as never));
  const [picks, setPicks] = useState<Record<string, string>>(Object.fromEntries(Object.entries(initial?.pool_picks ?? {}).map(([k, v]) => [k, String(v)])));
  const [bankOpen, setBankOpen] = useState(false);
  const pools = [...new Set(qs.map((q) => q.pool.trim()).filter(Boolean))];
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState<number | null>(null);
  const router = useRouter();
  const sections = pairs.filter((p) => p.subject_id === f.subject_id);
  const locked = initial?.locked ?? false;
  const setQ = (k: number, patch: Partial<QDraft>) => setQs((all) => all.map((q) => (q.key === k ? { ...q, ...patch } : q)));
  const move = (i: number, d: number) => setQs((all) => { const a = [...all]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; });
  const total = qs.reduce((n, q) => n + (Number(q.marks) || 0), 0);
  const build = (): QuestionIn[] => qs.map((q) => ({ ...buildOne(q), pool: q.pool.trim() || null, bank_id: q.bank_id }));
  const buildOne = (q: QDraft): QuestionIn => {
    const opts = q.options.map((x) => x.trim());
    // drop empty choices, renumbering the correct ones
    const keep = opts.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    const remap = (i: number) => keep.indexOf(i);
    if (q.kind === "grid") {
      const rows = q.rows.split("\n").map((x) => x.trim()).filter(Boolean);
      return { kind: q.kind, prompt: q.prompt, options: keep.map((i) => opts[i]), answer: isSurvey ? null : rows.map((_, r) => (q.gcorrect[r] != null && remap(q.gcorrect[r]) >= 0 ? remap(q.gcorrect[r]) : null)),
        marks: Number(q.marks) || 1, negative: 0, hint: q.hint, feedback: q.feedback, required: q.required, section_title: q.section ? q.section_title : null, section_note: q.section ? q.section_note : null,
        image_url: q.image_url || null, config: { rows } };
    }
    if (q.kind === "scale") {
      return { kind: q.kind, prompt: q.prompt, options: [], answer: isSurvey || q.sAns.trim() === "" ? null : Number(q.sAns), marks: Number(q.marks) || 1, negative: Number(q.negative) || 0,
        hint: q.hint, feedback: q.feedback, required: q.required, section_title: q.section ? q.section_title : null, section_note: q.section ? q.section_note : null, image_url: q.image_url || null,
        config: { min: Number(q.smin) || 0, max: Number(q.smax) || 5, low: q.low, high: q.high } as QConfig };
    }
    return {
      kind: q.kind, prompt: q.prompt, options: CHOICE(q.kind) ? keep.map((i) => opts[i]) : [],
      answer: q.kind === "single" || q.kind === "dropdown" ? (q.correct.length && remap(q.correct[0]) >= 0 ? remap(q.correct[0]) : null)
        : q.kind === "multi" ? q.correct.map(remap).filter((i) => i >= 0)
        : q.kind === "truefalse" ? q.tf : q.kind === "number" ? { value: Number(q.num), tolerance: Number(q.tol) || 0 }
        : q.kind === "text" ? q.accepted.split("\n").map((x) => x.trim()).filter(Boolean) : null,
      marks: Number(q.marks) || 1, negative: Number(q.negative) || 0, hint: q.hint, feedback: q.feedback, required: q.required,
      section_title: q.section ? q.section_title : null, section_note: q.section ? q.section_note : null, image_url: q.image_url || null,
    };
  };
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
    const badNum = isSurvey ? -1 : qs.findIndex((q) => q.kind === "number" && (q.num.trim() === "" || !Number.isFinite(Number(q.num)) || !Number.isFinite(Number(q.tol || "0"))));
    if (badNum >= 0) { setMsg({ ok: false, text: `Question ${badNum + 1}: the answer and the give-or-take must be plain numbers (like 3.14 or 1000).` }); return; }
    const r = await saveTest(initial?.id ?? null, { subject_id: f.subject_id, section_ids: f.section_ids, title: f.title, instructions: f.instructions, opens_at: fromLocal(f.opens), closes_at: fromLocal(f.closes),
      minutes: Number(f.minutes), attempts: Number(f.attempts) || 1, shuffle: f.shuffle, show_answers: f.show_answers, questions: build(),
      shuffle_options: f.shuffle_options, one_per_page: f.one_per_page, no_back: f.one_per_page && f.no_back, access_code: f.access_code.trim() || null,
      max_leaves: num(f.max_leaves), pass_marks: isSurvey ? null : num(f.pass_marks), pick_count: num(f.pick_count), done_message: f.done_message,
      kind: f.kind, anonymous: isSurvey && f.anonymous, location_mode: f.location_mode, zone_ids: f.zone_ids, ...rulesOut(rules),
      pool_picks: Object.fromEntries(pools.filter((p) => Number(picks[p]) > 0).map((p) => [p, Number(picks[p])])) });
    setMsg(r.ok ? { ok: true, text: `${r.message}${initial?.published ? "" : " Publish it when ready."}` } : { ok: false, text: r.error });
    if (r.ok && !initial) router.push(`/dashboard/tests?edit=${r.data}`); else if (r.ok) router.refresh();
  });
  const chk = (label: string, key: "shuffle" | "shuffle_options" | "one_per_page" | "no_back", disabled = false) => (
    <label className={`flex items-center gap-1.5 ${disabled ? "text-ink-500" : ""}`}><input type="checkbox" disabled={disabled} checked={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.checked })} />{label}</label>);
  return (
    <div className="mx-auto max-w-3xl space-y-3 text-[13px]">
      <Card className="border-t-4 border-t-[#2a5ee0]">
        <CardBody className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-[12px]">{!initial?.locked && ([["test", "Test or quiz (marked)"], ["survey", "Survey (not marked)"]] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-1"><input type="radio" name="form-kind" checked={f.kind === k} onChange={() => setF({ ...f, kind: k })} />{l}</label>))}
            {isSurvey && <label className="flex items-center gap-1"><input type="checkbox" checked={f.anonymous} disabled={initial?.locked} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} />Anonymous: staff see who responded, never who answered what</label>}</div>
          <div><label className="block text-[12px] text-ink-700">{isSurvey ? "Survey title" : "Test title"}</label><Input required className="h-11 border-0 border-b border-hair px-0 text-[22px] font-semibold shadow-none focus:ring-0" aria-label="Test title" placeholder={isSurvey ? "Untitled survey" : "Untitled test"} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
          <Textarea className="border-0 border-b border-hair px-0 shadow-none focus:ring-0" rows={2} aria-label="Instructions" placeholder="Instructions for students (optional)" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
          <p className="text-[12px] text-ink-500">{qs.length} question{qs.length === 1 ? "" : "s"}{isSurvey ? "" : ` ${total} marks`}{f.pick_count ? ` each student gets ${f.pick_count} at random` : ""}</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Who and when" />
        <CardBody className="space-y-3">
          <label className="block">Subject<Select required className="mt-1" aria-label="Test subject" value={f.subject_id} onChange={(e) => setF({ ...f, subject_id: Number(e.target.value), section_ids: [] })}>{subjects.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></label>
          <div className="flex flex-wrap gap-x-4 gap-y-1"><span className="text-ink-700">Sections:</span>{sections.map((s) => (
            <label key={s.section_id} className="flex items-center gap-1"><input type="checkbox" checked={f.section_ids.includes(s.section_id)} onChange={(e) => setF({ ...f, section_ids: e.target.checked ? [...f.section_ids, s.section_id] : f.section_ids.filter((x) => x !== s.section_id) })} />{s.label}</label>))}</div>
          <div className="grid gap-3 sm:grid-cols-4">
            <label>Opens<Input required type="datetime-local" className="mt-1" aria-label="Opens at" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></label>
            <label>Closes<Input required type="datetime-local" className="mt-1" aria-label="Closes at" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></label>
            <label>Timer (minutes)<Input required className="mt-1" inputMode="numeric" aria-label="Time limit in minutes" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></label>
            <label>Attempts<Input className="mt-1" inputMode="numeric" aria-label="Attempts allowed" value={f.attempts} onChange={(e) => setF({ ...f, attempts: e.target.value })} /></label>
          </div>
          <p className="hidden text-[12px] text-ink-500 sm:block">The timer starts when the student opens the test. It submits itself when time is up.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Exam settings" />
        <CardBody className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {chk("Shuffle the questions for each student", "shuffle")}
          {chk("Shuffle the choices in each question", "shuffle_options")}
          {chk("One question at a time", "one_per_page")}
          {chk("No going back to earlier questions", "no_back", !f.one_per_page)}
          <label className="flex items-center gap-2">Give each student<Input className="h-8 w-16" inputMode="numeric" aria-label="Questions picked for each student" placeholder="all" value={f.pick_count} onChange={(e) => setF({ ...f, pick_count: e.target.value })} />questions picked at random</label>
          <label className="flex items-center gap-2">Access code<Input className="h-8 w-32" aria-label="Access code" placeholder="none" value={f.access_code} onChange={(e) => setF({ ...f, access_code: e.target.value })} /></label>
          <label className="flex items-center gap-2">Submit if the student leaves the test page more than<Input className="h-8 w-14" inputMode="numeric" aria-label="Times the student may leave the page" placeholder="-" value={f.max_leaves} onChange={(e) => setF({ ...f, max_leaves: e.target.value })} />times</label>
          {!isSurvey && <label className="flex items-center gap-2">Pass mark<Input className="h-8 w-16" inputMode="decimal" aria-label="Pass mark" placeholder="none" value={f.pass_marks} onChange={(e) => setF({ ...f, pass_marks: e.target.value })} />of {f.pick_count ? "the marks given" : total}</label>}
          {!isSurvey && <label className="flex items-center gap-2 sm:col-span-2">Correct answers shown<Select className="h-8" aria-label="When answers are shown" value={f.show_answers} onChange={(e) => setF({ ...f, show_answers: e.target.value })}>
            <option value="after_close">after the test closes</option><option value="after_submit">right after submitting</option><option value="never">never</option></Select></label>}
          <label className="block sm:col-span-2">Message after submitting (optional)<Input className="mt-1" aria-label="Message after submitting" placeholder="e.g. Results on Friday." value={f.done_message} onChange={(e) => setF({ ...f, done_message: e.target.value })} /></label>
          <p className="text-[12px] text-ink-500 sm:col-span-2">Switching tabs or apps is counted. Copy and right-click are blocked.</p>
        </CardBody>
      </Card>

      <ProctorSettings r={rules} set={setRules} survey={isSurvey} />
      {pools.length > 0 && <Card>
        <CardHeader title="Question pools" />
        <CardBody className="space-y-2">
          {pools.map((p) => { const n = qs.filter((q) => q.pool.trim() === p).length; return (
            <label key={p} className="flex items-center gap-2">Pool <b>{p}</b> ({n} question{n === 1 ? "" : "s"}): give each student<Input className="h-8 w-16" inputMode="numeric" aria-label={`Questions picked from pool ${p}`} placeholder="all" value={picks[p] ?? ""} onChange={(e) => setPicks({ ...picks, [p]: e.target.value })} />at random</label>); })}
          <p className="hidden text-[12px] text-ink-500 sm:block">Questions outside a pool go to everyone.</p>
        </CardBody>
      </Card>}

      <Card>
        <CardHeader title="Where students take it" />
        <CardBody className="space-y-2">
          {([["off", "Anywhere; location not asked"], ["record", "Anywhere, but record where each student is"], ["inside", "Only inside the exam areas (location required)"]] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-1.5"><input type="radio" name="loc" checked={f.location_mode === k} disabled={k === "inside" && !zones.length} onChange={() => setF({ ...f, location_mode: k })} />{l}</label>))}
          {!zones.length && <p className="text-[12px] text-ink-500">No exam areas. Add them in Settings, Exam areas.</p>}
          {f.location_mode !== "off" && zones.length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1 pl-5"><span className="text-ink-700">Areas:</span>{zones.map((z) => (
            <label key={z.id} className="flex items-center gap-1"><input type="checkbox" checked={f.zone_ids.includes(z.id)} onChange={(e) => setF({ ...f, zone_ids: e.target.checked ? [...f.zone_ids, z.id] : f.zone_ids.filter((x) => x !== z.id) })} />{z.name} ({z.radius_m >= 1000 ? `${z.radius_m / 1000} km` : `${z.radius_m} m`})</label>))}
            <span className="text-[12px] text-ink-500">{f.zone_ids.length ? "" : "None ticked: any of the campus's areas."}</span></div>}
          <p className="text-[12px] text-ink-500">Location is checked at the start and every half minute. Leaving the area is shown to the teacher and invigilators. Location can be off by some metres or faked: a check, not proof.</p>
        </CardBody>
      </Card>

      {initial && <Card>
        <CardHeader title={`Invigilators${invig.length ? ` (${invig.length})` : ""}`} />
        <CardBody className="space-y-2">
          <p className="text-[12px] text-ink-500">Invigilators and this subject&apos;s teachers can watch live. They can&apos;t change the test.</p>
          <Input className="h-8 w-64" aria-label="Find staff" placeholder="Find a member of staff" value={invQ} onChange={(e) => setInvQ(e.target.value)} />
          <div className="flex max-h-48 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">{staff.filter((x) => invig.includes(x.id) || (invQ.trim().length > 1 && x.name.toLowerCase().includes(invQ.trim().toLowerCase()))).slice(0, 60).map((x) => (
            <label key={x.id} className="flex items-center gap-1"><input type="checkbox" checked={invig.includes(x.id)} onChange={(e) => setInvig(e.target.checked ? [...invig, x.id] : invig.filter((y) => y !== x.id))} />{x.name}</label>))}</div>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await setInvigilators(initial.id, invig); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); })}>Save invigilators</Button>
        </CardBody>
      </Card>}

      {initial && !survey && <Card>
        <CardHeader title="Exam room (large exams)" />
        <CardBody className="space-y-2">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={room} disabled={pending} onChange={(e) => { const v = e.target.checked; start(async () => { const r = await setTestRoom(initial.id, v); if (r.ok) setRoom(v); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); }); }} />Run this exam through the exam room</label>
          <p className="text-[12px] text-ink-500">For an exam that hundreds or thousands of students take at the same time. Their answers and check-ins are gathered and stored together, and students pressing Start at the same moment are let in a few at a time. The rules, the timer and what invigilators see stay the same, and an answer shows as saved only once it is stored.</p>
        </CardBody>
      </Card>}

      {bankOpen && !locked && <BankPicker subjectId={f.subject_id} onClose={() => setBankOpen(false)} onAdd={(bq, pool) => {
        setQs((all) => [...all.filter((q) => q.prompt.trim()), ...bq.map((b) => fromBank(b, pool))]);
        setBankOpen(false); setMsg({ ok: true, text: `${bq.length} question${bq.length === 1 ? "" : "s"} added from the bank. Save the test to keep them.` });
      }} />}
      {locked && <p className="rounded-sm border border-hair bg-panel px-3 py-2 text-ink-700">Students have started, so questions are locked. Timing, sections and settings can still change.</p>}
      {qs.map((q, i) => (
        <div key={q.key} className="space-y-2">
          {q.section && <Card className="border-l-4 border-l-[#2a5ee0]"><CardBody className="space-y-1">
            <Input className="h-9 text-[15px] font-semibold" aria-label={`Section title before question ${i + 1}`} disabled={locked} placeholder="Section title (for example: Part A)" value={q.section_title} onChange={(e) => setQ(q.key, { section_title: e.target.value })} />
            <Input className="h-8" aria-label={`Section description before question ${i + 1}`} disabled={locked} placeholder="Description (optional)" value={q.section_note} onChange={(e) => setQ(q.key, { section_note: e.target.value })} />
          </CardBody></Card>}
          <Card>
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-start gap-2">
                <span className="mt-2 w-6 text-ink-500 tabular">{i + 1}.</span>
                <div className="min-w-[14rem] flex-1"><label className="block text-[12px] text-ink-700">Question</label><Textarea required className="w-full" rows={2} aria-label={`Question ${i + 1} text`} disabled={locked} placeholder="Question" value={q.prompt} onChange={(e) => setQ(q.key, { prompt: e.target.value })} /></div>
                <Select className="h-9 w-56" aria-label={`Question ${i + 1} kind`} disabled={locked} value={q.kind} onChange={(e) => setQ(q.key, { kind: e.target.value as Kind, correct: [] })}>{(Object.keys(KIND) as Kind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select>
              </div>
              <div className="ml-8 space-y-2">
                {q.image_url ? <div className="flex items-start gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={q.image_url} alt={`Picture for question ${i + 1}`} className="max-h-48 rounded-sm border border-hair" />
                  {!locked && <button type="button" className="text-[12px] text-ink-500 hover:text-down" onClick={() => setQ(q.key, { image_url: "" })}>remove picture</button>}</div>
                  : !locked && <label className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[#2a5ee0] hover:underline">{uploading === q.key ? "Uploading…" : "Add a picture"}
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" aria-label={`Picture for question ${i + 1}`} onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(q.key, file); e.target.value = ""; }} /></label>}
                {(CHOICE(q.kind) || q.kind === "grid") && <div className="space-y-1.5"><p className="text-[12px] text-ink-700">{q.kind === "grid" ? "Columns" : "Choices"} <span className="text-cx-bad">*</span></p>
                  {q.options.map((o, k) => (
                    <div key={k} className="flex items-center gap-2">
                      {!isSurvey && q.kind !== "grid" ? <input type={q.kind === "multi" ? "checkbox" : "radio"} name={`correct-${q.key}`} disabled={locked} aria-label={`Choice ${k + 1} is correct`} title="Correct answer" checked={q.correct.includes(k)}
                        onChange={(e) => setQ(q.key, { correct: q.kind === "multi" ? (e.target.checked ? [...q.correct, k] : q.correct.filter((x) => x !== k)) : [k] })} /> : <span className="w-3 text-ink-300">{q.kind === "multi" ? "□" : "○"}</span>}
                      <Input required={k < 2} className={`h-8 flex-1 ${q.correct.includes(k) ? "border-up" : ""}`} aria-label={`Question ${i + 1} choice ${k + 1}`} disabled={locked} placeholder={`Choice ${k + 1}`} value={o}
                        onChange={(e) => setQ(q.key, { options: q.options.map((x, j) => (j === k ? e.target.value : x)) })}
                        onKeyDown={(e) => { if (e.key === "Enter" && !locked) { e.preventDefault(); setQ(q.key, { options: [...q.options.slice(0, k + 1), "", ...q.options.slice(k + 1)], correct: q.correct.map((c) => (c > k ? c + 1 : c)), gcorrect: q.gcorrect.map((c) => (c != null && c > k ? c + 1 : c)) }); } }}
                        onPaste={(e) => { const t = e.clipboardData.getData("text"); if (t.includes("\n") && !locked) { e.preventDefault(); const lines = t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); setQ(q.key, { options: [...q.options.slice(0, k), ...lines, ...q.options.slice(k + 1)], correct: [], gcorrect: [] }); } }} />
                      {!locked && q.options.length > 2 && <button type="button" aria-label={`Remove choice ${k + 1}`} className="px-1 text-ink-500 hover:text-down" onClick={() => setQ(q.key, { options: q.options.filter((_, j) => j !== k), correct: q.correct.filter((c) => c !== k).map((c) => (c > k ? c - 1 : c)),
                        gcorrect: q.gcorrect.map((c) => (c == null || c === k ? (undefined as unknown as number) : c > k ? c - 1 : c)) })}>×</button>}
                    </div>))}
                  {!locked && <button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => setQ(q.key, { options: [...q.options, ""] })}>Add a choice</button>}
                  <p className="text-[12px] text-ink-500">{isSurvey || q.kind === "grid" ? "" : `Tick the correct ${q.kind === "multi" ? "choices" : "choice"}. `}Paste a list to add several.</p>
                </div>}
                {q.kind === "grid" && <div className="space-y-1.5">
                  <label className="block">Rows, one per line<Textarea className="mt-1" rows={3} aria-label={`Question ${i + 1} rows`} disabled={locked} placeholder={"run\nhappy"} value={q.rows} onChange={(e) => setQ(q.key, { rows: e.target.value, gcorrect: gridKeysForRows(q.rows, e.target.value, q.gcorrect) })} /></label>
                  {!isSurvey && q.rows.split("\n").map((x) => x.trim()).filter(Boolean).length > 0 && <div className="overflow-x-auto"><table className="text-[12px]"><thead><tr><th />{q.options.map((o, c) => <th key={c} className="px-2 font-normal text-ink-700">{o || `Column ${c + 1}`}</th>)}</tr></thead>
                    <tbody>{q.rows.split("\n").map((x) => x.trim()).filter(Boolean).map((row, r) => (
                      <tr key={r}><td className="pr-2">{row}</td>{q.options.map((_, c) => <td key={c} className="px-2 text-center"><input type="radio" disabled={locked} name={`grid-${q.key}-${r}`} aria-label={`Row ${r + 1} correct column ${c + 1}`} checked={q.gcorrect[r] === c}
                        onChange={() => { const g = [...q.gcorrect]; g[r] = c; setQ(q.key, { gcorrect: g }); }} /></td>)}</tr>))}</tbody></table>
                    <p className="text-[12px] text-ink-500">Tick the correct column in each row. Marks are shared across rows.</p></div>}
                </div>}
                {q.kind === "scale" && <div className="flex flex-wrap items-center gap-2">
                  <Select className="h-8 w-16" aria-label={`Question ${i + 1} scale from`} disabled={locked} value={q.smin} onChange={(e) => setQ(q.key, { smin: e.target.value })}>{["0", "1"].map((v) => <option key={v}>{v}</option>)}</Select>to
                  <Select className="h-8 w-16" aria-label={`Question ${i + 1} scale to`} disabled={locked} value={q.smax} onChange={(e) => setQ(q.key, { smax: e.target.value })}>{["2", "3", "4", "5", "6", "7", "8", "9", "10"].map((v) => <option key={v}>{v}</option>)}</Select>
                  <Input className="h-8 w-36" aria-label={`Question ${i + 1} low label`} disabled={locked} placeholder="Label (optional)" value={q.low} onChange={(e) => setQ(q.key, { low: e.target.value })} />
                  <Input className="h-8 w-36" aria-label={`Question ${i + 1} high label`} disabled={locked} placeholder="Label (optional)" value={q.high} onChange={(e) => setQ(q.key, { high: e.target.value })} />
                  {!isSurvey && <label className="flex items-center gap-1">Correct point<Input className="h-8 w-14" aria-label={`Question ${i + 1} correct point`} disabled={locked} placeholder="none" value={q.sAns} onChange={(e) => setQ(q.key, { sAns: e.target.value })} /></label>}
                  {!isSurvey && q.sAns.trim() === "" && <span className="text-[12px] text-ink-500">No correct point: an opinion, not marked.</span>}
                </div>}
                {q.kind === "truefalse" && !isSurvey && <label className="flex items-center gap-2">Correct answer<Select className="h-8 w-28" aria-label={`Question ${i + 1} correct answer`} disabled={locked} value={q.tf ? "true" : "false"} onChange={(e) => setQ(q.key, { tf: e.target.value === "true" })}><option value="true">True</option><option value="false">False</option></Select></label>}
                {q.kind === "number" && !isSurvey && <div className="flex flex-wrap gap-3"><label className="flex items-center gap-1">Answer<Input required className="h-8 w-28" aria-label={`Question ${i + 1} answer`} disabled={locked} value={q.num} onChange={(e) => setQ(q.key, { num: e.target.value })} /></label>
                  <label className="flex items-center gap-1">give or take<Input className="h-8 w-20" aria-label={`Question ${i + 1} tolerance`} disabled={locked} value={q.tol} onChange={(e) => setQ(q.key, { tol: e.target.value })} /></label></div>}
                {q.kind === "text" && !isSurvey && <label className="block">Accepted answers, one per line (capitals and spaces don&apos;t matter)<Textarea required className="mt-1" rows={2} aria-label={`Question ${i + 1} accepted answers`} disabled={locked} placeholder={"Tagore\nRabindranath Tagore"} value={q.accepted} onChange={(e) => setQ(q.key, { accepted: e.target.value })} /></label>}
                {q.kind === "short" && !isSurvey && <p className="text-ink-500">You mark it after the test.</p>}
                {q.kind === "long" && !isSurvey && <p className="text-ink-500">Long answer (up to 30,000 characters). You mark it after the test.</p>}
                {q.kind === "file" && !isSurvey && <p className="text-ink-500">Students upload a PDF or picture (up to 10 MB). You mark it after the test.</p>}
                {q.more && <div className="grid gap-2 sm:grid-cols-2">
                  <label>Help text under the question<Input className="mt-1 h-8" aria-label={`Question ${i + 1} help text`} disabled={locked} value={q.hint} onChange={(e) => setQ(q.key, { hint: e.target.value })} /></label>
                  <label>Feedback shown with the answer<Input className="mt-1 h-8" aria-label={`Question ${i + 1} feedback`} disabled={locked} placeholder="Why this is the answer" value={q.feedback} onChange={(e) => setQ(q.key, { feedback: e.target.value })} /></label>
                </div>}
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t border-hair pt-2">
                {!isSurvey && <label className="flex items-center gap-1">Marks<Input className="h-8 w-14" aria-label={`Question ${i + 1} marks`} disabled={locked} value={q.marks} onChange={(e) => setQ(q.key, { marks: e.target.value })} /></label>}
                {!isSurvey && q.kind !== "short" && q.kind !== "grid" && <label className="flex items-center gap-1">Minus if wrong<Input className="h-8 w-14" aria-label={`Question ${i + 1} negative marks`} disabled={locked} value={q.negative} onChange={(e) => setQ(q.key, { negative: e.target.value })} /></label>}
                <label className="flex items-center gap-1"><input type="checkbox" disabled={locked} checked={q.required} onChange={(e) => setQ(q.key, { required: e.target.checked })} />Required</label>
                {!isSurvey && <label className="flex items-center gap-1">Pool<Input className="h-8 w-24" aria-label={`Question ${i + 1} pool`} disabled={locked} placeholder="none" value={q.pool} onChange={(e) => setQ(q.key, { pool: e.target.value })} /></label>}
                <span className="ml-auto flex flex-wrap items-center gap-2 text-[12px]">
                  <button type="button" className="text-[#2a5ee0] hover:underline" onClick={() => setQ(q.key, { more: !q.more })}>{q.more ? "Less" : "Help text, feedback"}</button>
                  {!locked && <>
                    <button type="button" className="text-[#2a5ee0] hover:underline" onClick={() => setQ(q.key, { section: !q.section })}>{q.section ? "No section here" : "Start a section"}</button>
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
        {!locked && !isSurvey && <Button size="sm" variant="ghost" onClick={() => setBankOpen(!bankOpen)}>From the question bank</Button>}
        {initial && !isSurvey && <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await bankFromTest(initial.id, ""); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); })}>Save questions to the bank</Button>}
        <Button disabled={pending || uploading !== null} onClick={save}>Save the test</Button>
        {initial && <Button variant="subtle" disabled={pending} onClick={() => start(async () => { const r = await publishTest(initial.id, !initial.published); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>{initial.published ? "Hide from students" : "Publish to students"}</Button>}
        {initial && <Button variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await copyTest(initial.id); if (r.ok) router.push(`/dashboard/tests?edit=${r.data}`); else setMsg({ ok: false, text: r.error }); })}>Make a copy</Button>}
        <span className="self-center"><Note m={msg} /></span>
      </div>
    </div>
  );
}

// The student takes the test: the server keeps the time; each answer is saved as it is chosen.
// the device's location (null when refused or not available in time)
const getPos = () => new Promise<Where>((res) => {
  if (typeof navigator === "undefined" || !navigator.geolocation) { res(null); return; }
  setTimeout(() => res(null), 20000);
  navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => res(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
});

export function TakeTest({ testId, needsCode = false, location = "off", rules, resume = false, survey = false }: { testId: number; needsCode?: boolean; location?: "off" | "record" | "inside"; rules?: Rules | null; resume?: boolean; survey?: boolean }) {
  // 0820: every test needs the device's precise location (surveys only when the survey asks for it)
  const useLoc = !survey || location !== "off";
  // a proctored test (or one limited to allowed networks): the server checks the network and device first; a proctored
  // test first says what is recorded and asks for agreement
  const proctored = !!rules && (rules.proctor || rules.ip_rules);
  const [gate, setGate] = useState(!!rules?.proctor);
  const [pinfo, setPinfo] = useState<ProctorInfo | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [other, setOther] = useState(false);              // the attempt is open on another device: refused here
  const [t, setT] = useState<Started | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [askCode, setAskCode] = useState(needsCode);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [left, setLeft] = useState(0);
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState<{ score: number | null; to_mark: number; held?: boolean; ended?: string | null; flags?: boolean } | null>(null);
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
  // which answers the server has confirmed: only these count as answered. An answer that failed to save is listed and retried.
  const [saved, setSaved] = useState<Set<number>>(new Set());
  const [failedIds, setFailedIds] = useState<Set<number>>(new Set());
  const failedRef = useRef(new Set<number>());
  const ver = useRef(new Map<number, number>());
  const tries = useRef(new Map<number, number>());
  const pos = useRef<Where>(null);
  const [needLoc, setNeedLoc] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; setExamRoom(false); }; }, []);
  const open = (c?: string, ack = false) => start(async () => {
    if (useLoc) pos.current = (await getPos()) ?? pos.current;
    if (!survey && !pos.current) { setNeedLoc(true); setErr("Allow location to start this test."); return; }
    let r = await startTest(testId, c, pos.current, { ack });
    // 0845: a room exam's start waiting for its turn: asked again quietly, still showing "Opening the test…" (no message)
    while (!r.ok && "busy" in r && alive.current) {
      await new Promise((ok) => setTimeout(ok, 1000 + Math.floor(Math.random() * 2000)));
      r = await startTest(testId, c, pos.current, { ack });
    }
    if (!r.ok) {
      if ("otherDevice" in r) { setOther(true); setErr(r.error); return; }
      if ("needLocation" in r) { setNeedLoc(true); setErr(r.error); return; }
      if ("needAdmit" in r) { setErr(r.error); return; }
      if ("busy" in r) return;   // the page was closed while waiting for its turn
      if (/access code/i.test(r.error)) { setAskCode(true); setErr(c ? r.error : null); } else setErr(r.error);
      return;
    }
    setNeedLoc(false); setOther(false);
    skew.current = new Date(r.data.now ?? Date.now()).getTime() - Date.now();
    setAnswers(r.data.answers ?? {}); setSaved(new Set(Object.keys(r.data.answers ?? {}).map(Number))); setLeaves(r.data.leaves ?? 0); setAskCode(false); setErr(null);
    const p = Math.max(0, (r.data.pos ?? 1) - 1); setCur(r.data.one_per_page ? p : 0); setFloor(r.data.no_back ? p : 0);
    try { setReview(new Set(JSON.parse(localStorage.getItem(`ct-review-${r.data.attempt}`) ?? "[]") as number[])); } catch { /* none kept */ }
    setExamRoom(!!r.data.room);
    setT(r.data); setGate(false); setPinfo(r.data.proctor ?? null);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!needsCode && !rules?.proctor) open(); }, [testId]);
  // what the server says about the attempt: warnings, more time, ended by the invigilator, auto-submitted
  const onInfo = (info: ProctorInfo) => {
    setPinfo((old) => ({ ...(old ?? {}), ...info }));
    if (info.inside !== undefined) setWhere(info);
    if (info.deadline) setT((x) => (x && x.deadline !== info.deadline ? { ...x, deadline: info.deadline! } : x));
    if (info.submitted && !submitted.current) { submitted.current = true; setDone({ score: null, to_mark: 0, held: true, ended: info.ended ? info.end_reason ?? "" : null, flags: !!info.flags_end }); }
  };
  const attempt = t?.attempt ?? 0;
  const send = (qid: number, v: unknown): Promise<boolean> => {
    latest.current.set(qid, v);
    const n = (ver.current.get(qid) ?? 0) + 1; ver.current.set(qid, n);
    const ok = () => { if (ver.current.get(qid) !== n) return; tries.current.delete(qid); failedRef.current.delete(qid); setFailedIds(new Set(failedRef.current)); if (!failedRef.current.size) setMsg((m) => (m && !m.ok ? null : m)); setSaved((s) => new Set(s).add(qid)); };
    const bad = (taken: boolean) => {
      if (ver.current.get(qid) !== n) return;   // a newer answer for this question is on its way
      failedRef.current.add(qid); setFailedIds(new Set(failedRef.current));
      if (taken) return;
      const k = tries.current.get(qid) ?? 0; tries.current.set(qid, k + 1);
      setTimeout(() => { if (!submitted.current && ver.current.get(qid) === n && failedRef.current.has(qid)) void send(qid, v); }, Math.min(3000 * 2 ** k, 20000));
    };
    const pr: Promise<boolean> = liveSave(attempt, qid, v, () => ver.current.get(qid) === n).then((r) => { if (r.ok) ok(); else { bad(isTakenOver(r.error)); if (isTakenOver(r.error)) setLost(r.error); setMsg({ ok: false, text: /fetch|network|load failed/i.test(r.error) ? "No connection: the answer is not saved yet. We keep trying." : r.error }); } return r.ok; },
      () => { bad(false); setMsg({ ok: false, text: "No connection: the answer was not saved. Try again." }); return false; });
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
  useEffect(() => {
    if (!attempt || done || !useLoc || typeof navigator === "undefined" || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition((p) => { pos.current = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; }, () => { /* keeps the last */ }, { enableHighAccuracy: true, maximumAge: 20000 });
    return () => navigator.geolocation.clearWatch(w);
  }, [attempt, done, useLoc]);
  const curRef = useRef(0);
  useEffect(() => { curRef.current = cur; }, [cur]);
  const [where, setWhere] = useState<{ inside?: boolean | null; dist?: number | null; zone?: string | null } | null>(null);
  useEffect(() => {
    if (!attempt || done) return;
    const beat = () => {
      if (submitted.current) return;
      // every test: the check-in carries the device's latest location, and tells this page if the attempt moved to another device
      void proctorPing(attempt, curRef.current + 1, document.visibilityState !== "hidden", pos.current).then((r) => { if (r.ok) onInfo(r.info); else if (isTakenOver(r.error)) setLost(r.error); }, () => { /* offline */ });
    };
    beat(); const h = setInterval(beat, 50000 + Math.floor(Math.random() * 20000));
    const onShow = () => { if (document.visibilityState === "visible") beat(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(h); document.removeEventListener("visibilitychange", onShow); };
  }, [attempt, done]);
  const lastCur = useRef<number | null>(null);
  useEffect(() => { if (attempt && !done && !submitted.current && lastCur.current !== null && lastCur.current !== cur) void livePing(attempt, cur + 1, true, pos.current); lastCur.current = cur; }, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  // leaving the page (another tab or app) is counted; past the teacher's limit the test is submitted
  useEffect(() => {
    if (!attempt || done) return;
    const onHide = () => {
      if (document.visibilityState !== "hidden" || submitted.current) return;
      // typed answers are saved first, so a submit on the limit keeps them
      void flush().catch(() => false).then(() => liveLeave(attempt)).then((r) => {
        if (!r.ok) return;
        setLeaves(r.data.leaves);
        if (r.data.submitted) { submitted.current = true; void submitTest(attempt).then((x) => { if (x.ok) setDone(x.data); }, () => setMsg({ ok: false, text: "The test was submitted. Reload to see the score." })); }
      });
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flush reads refs and the attempt
  }, [attempt, done]);
  const unsave = (qid: number) => setSaved((s) => { if (!s.has(qid)) return s; const n = new Set(s); n.delete(qid); return n; });
  const put = (qid: number, v: unknown) => { setAnswers((a) => ({ ...a, [qid]: v })); unsave(qid); void send(qid, v); };
  // typed answers: saved shortly after typing stops (and flushed before moving on or submitting)
  const type = (qid: number, v: unknown) => { setAnswers((a) => ({ ...a, [qid]: v })); unsave(qid); latest.current.set(qid, v); const old = timers.current.get(qid); if (old) clearTimeout(old); timers.current.set(qid, setTimeout(() => { timers.current.delete(qid); send(qid, v); }, 800)); };
  const has = (qid: number) => { const v = answers[qid]; return v != null && v !== "" && !(Array.isArray(v) && (v.length === 0 || v.some((x) => x === null))); };
  const flag = (qid: number) => { const n = new Set(review); if (n.has(qid)) n.delete(qid); else n.add(qid); setReview(n); try { localStorage.setItem(`ct-review-${attempt}`, JSON.stringify([...n])); } catch { /* fine */ } };
  const go = (i: number) => start(async () => {
    if (!t) return;
    const saved = await flush();
    if (t.no_back) {
      // one question further at a time; the server then hands out the next question
      if (!saved) return;
      const n = await liveNext(attempt); if (!n.ok) { setMsg({ ok: false, text: n.error }); return; }
      setT({ ...t, questions: n.questions, pos: n.pos }); setFloor(n.pos - 1); setCur(n.pos - 1); return;
    }
    if (t.one_per_page) void testAdvance(attempt, i + 1);   // to come back to the furthest question after a reload
    setCur(i);
    if (!t.one_per_page) document.getElementById(`q-${t.questions[i].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  if (askCode && !t) return (
    <Card><CardBody className="space-y-2 text-[14px]">
      <p className="font-medium text-ink-900">This test needs the access code from your teacher.</p>
      <div className="flex items-end gap-2"><div><label className="block text-[12px] text-ink-700">Access code</label><Input required className="w-48" aria-label="Access code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && code.trim()) open(code); }} /></div>
        <Button disabled={pending || !code.trim()} onClick={() => open(code)}>Start the test</Button></div>
      {err && <p role="alert" className="text-[13px] text-down">{err}</p>}
      <Link href="/dashboard/tests" className="text-[13px] text-[#2a5ee0] underline">Back</Link>
    </CardBody></Card>);
  if (other && !t) return (
    <Card><CardBody className="space-y-2 text-[14px]">
      <p className="font-semibold text-ink-900">This test is already open on another device. Ask your teacher.</p>
      <p className="text-[13px] text-ink-700">Your teacher can move the test to this device. Then press Try again.</p>
      <div className="flex gap-2"><Button disabled={pending} onClick={() => open(code || undefined)}>{pending ? "Checking…" : "Try again"}</Button><Link href="/dashboard/tests" className="self-center text-[13px] text-[#2a5ee0] underline">Back</Link></div>
    </CardBody></Card>);
  if (needLoc && !t) return (
    <Card><CardBody className="space-y-2 text-[14px]">
      <p className="font-medium text-ink-900">Allow location to start this test.</p>
      {err && <p role="alert" className="text-[13px] text-down">{err}</p>}
      <p className="text-[13px] text-ink-700">Allow location for this site in your browser, turn on location on your phone, then try again.</p>
      <div className="flex gap-2"><Button disabled={pending} onClick={() => open(code || undefined)}>{pending ? "Checking where you are…" : "Try again"}</Button><Link href="/dashboard/tests" className="self-center text-[13px] text-[#2a5ee0] underline">Back</Link></div>
    </CardBody></Card>);
  if (lost) return (
    <Card><CardBody className="space-y-2 text-[14px]"><p className="font-semibold text-ink-900">This exam is now open on another device</p>
      <p className="text-ink-700">It closed here because you opened it on another device. Your invigilator is told. Continue on the last device.</p>
      <Link href="/dashboard/tests" className="text-[#2a5ee0] underline">Back to tests</Link></CardBody></Card>);
  if (gate && !t && rules) return <ProctorNotice rules={rules} resume={resume} needsCode={needsCode && !resume} busy={pending} error={err}
    onAgree={(c) => { if (rules.fullscreen) void enterFullscreen(); open(c || undefined, true); }} />;
  if (err && !t) return <p role="alert" className="text-[13px] text-down">{err} <Link href="/dashboard/tests" className="text-[#2a5ee0] underline">Back</Link></p>;
  if (!t) return <p className="text-[13px] text-ink-500">Opening the test…</p>;
  if (done) return (
    <Card><CardBody className="space-y-2 text-[14px]"><p className="font-semibold text-ink-900">Submitted.</p>
      {t.done_message && <p className="text-ink-700">{t.done_message}</p>}
      {done.ended != null && <p className="text-down">Your invigilator ended this attempt{done.ended ? `: ${done.ended}` : ""}. Your answers up to then are kept.</p>}
      {done.flags && <p className="text-down">The exam was submitted automatically because of activity during it. Your answers so far are kept.</p>}
      {(t as { kind?: string }).kind !== "survey" && (done.score == null || done.held
        ? <p>Your answers are saved. The results are shown when your {rules?.exam ? "examinations department" : "teacher"} releases them.</p>
        : <p>Score so far: {Number(done.score)} of {Number(t.total)}{done.to_mark ? ` (${done.to_mark} written answer${done.to_mark === 1 ? "" : "s"} still to be marked by the teacher)` : ""}.</p>)}
      <Link href="/dashboard/tests" className="text-[#2a5ee0] underline">Back to tests</Link></CardBody></Card>);

  const qsAll = t.questions;
  const count = t.count ?? qsAll.length;
  const answered = qsAll.filter((q) => has(q.id) && saved.has(q.id)).length;
  const saving = qsAll.filter((q) => has(q.id) && !saved.has(q.id) && !failedIds.has(q.id)).length;
  const failedNos = qsAll.map((q, k) => (failedIds.has(q.id) ? k + 1 : 0)).filter(Boolean);
  const retryNow = () => { for (const qid of [...failedRef.current]) void send(qid, latest.current.get(qid)); };
  const missing = qsAll.filter((q) => q.required && !has(q.id));
  const shown = t.one_per_page ? [qsAll[cur]] : qsAll;
  const askSubmit = async () => {
    if (failedRef.current.size) { retryNow(); await flush(); }
    else if (timers.current.size || inflight.current.size) await flush();
    const notSaved = failedRef.current.size;
    const unanswered = count - answered;
    if (notSaved) { if (!confirm(`${notSaved} answer${notSaved === 1 ? " is" : "s are"} NOT saved (question${notSaved === 1 ? "" : "s"} ${qsAll.filter((q) => failedRef.current.has(q.id)).map((q) => qsAll.indexOf(q) + 1).join(", ")}). If you submit now ${notSaved === 1 ? "it" : "they"} will be lost. Submit anyway?`)) return; submit(); return; }
    if (missing.length) { setMsg({ ok: false, text: `Answer the required question${missing.length === 1 ? "" : "s"} (marked *) first: ${missing.map((q) => qsAll.indexOf(q) + 1).join(", ")}.` }); return; }
    const text = unanswered ? `${unanswered} question${unanswered === 1 ? " is" : "s are"} not answered. Submit the test? You can't change answers afterwards.` : "Submit the test? You can't change answers afterwards.";
    if (confirm(text)) submit();
  };
  const body = (
    <div className="space-y-3 text-[14px]" onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <div className="sticky top-0 z-10 space-y-2 rounded-sm border border-hair bg-white px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b>{t.title}</b>
          <span className="flex items-center gap-3 text-[13px]"><span className="text-ink-500">{answered} of {count} answered (saved){saving ? ` saving ${saving}…` : ""}</span>
            <span className={`tabular font-semibold ${left < 60 ? "text-down" : "text-ink-900"}`} aria-live="off">Time left {Math.floor(left / 3600) ? `${Math.floor(left / 3600)}:` : ""}{String(Math.floor((left % 3600) / 60)).padStart(Math.floor(left / 3600) ? 2 : 1, "0")}:{String(left % 60).padStart(2, "0")}</span></span>
        </div>
        <div className="flex flex-wrap gap-1" role="navigation" aria-label="Question palette">{Array.from({ length: count }, (_, i) => {
          const q = qsAll[i]; const on = !!q && has(q.id) && saved.has(q.id); const rv = !!q && review.has(q.id);
          return (
            <button key={i} type="button" disabled={pending || !q || t.no_back} onClick={() => go(i)} aria-label={`Question ${i + 1}${on ? ", answered" : ""}${rv ? ", marked for review" : ""}`}
              className={`h-7 w-7 rounded-sm border text-[12px] tabular ${t.one_per_page && i === cur ? "ring-2 ring-ink-900" : ""} ${t.no_back && i < floor ? "opacity-50" : ""} ${rv ? "border-[#B86E00] bg-[#FFF4CE] text-[#7A4A00]" : on ? "border-[#2a5ee0] bg-[#c8102e] text-white" : "border-hair bg-white text-ink-700"}`}>{i + 1}</button>);
        })}</div>
        <p className="text-[11px] text-ink-500"><span className="mr-2 inline-block h-2 w-2 bg-[#c8102e]" />answered <span className="mx-2 inline-block h-2 w-2 border border-[#B86E00] bg-[#FFF4CE]" />marked for review{t.no_back ? " earlier questions cannot be reopened" : ""}</p>
      </div>
      {where && where.inside === false && <p role="alert" className="rounded-sm border border-down bg-[#FDE7E9] px-3 py-2 text-[13px] text-down">You seem to be outside the exam area{where.zone ? ` (${where.zone})` : ""}{where.dist ? `, about ${where.dist} m away` : ""}. Your teacher can see this.</p>}
      {leaves > 0 && <p role="alert" className="rounded-sm border border-[#B86E00] bg-[#FFF4CE] px-3 py-2 text-[13px] text-[#7A4A00]">You left the test page {leaves} time{leaves === 1 ? "" : "s"}{t.max_leaves ? `; after ${t.max_leaves} the test is submitted` : ""}. Your teacher can see this.</p>}
      {t.instructions && (cur === 0 || !t.one_per_page) && <p className="text-[13px] text-ink-700">{t.instructions}</p>}
      {failedNos.length > 0 && <p role="alert" className="rounded-sm border border-down bg-[#FDE7E9] px-3 py-2 text-[13px] text-down">Not saved yet: question{failedNos.length === 1 ? "" : "s"} {failedNos.join(", ")}. Slow connection; we keep trying. Don&apos;t submit until this goes away. <button type="button" className="underline" onClick={retryNow}>Try again now</button></p>}
      <Note m={msg} />
      {shown.map((x) => { const i = qsAll.indexOf(x); return (
        <div key={x.id} id={`q-${x.id}`} className="space-y-2">
          {x.section_title && <div className="rounded-sm border-l-4 border-[#2a5ee0] bg-[#f4f5f5] px-3 py-2"><p className="font-semibold text-ink-900">{x.section_title}</p>{x.section_note && <p className="text-[13px] text-ink-700">{x.section_note}</p>}</div>}
          <Card><CardBody className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <p className="select-none font-medium text-ink-900">{i + 1}. {x.prompt}{x.required && <span className="text-down" aria-label="required"> *</span>} {(t as { kind?: string }).kind !== "survey" && <span className="text-[12px] font-normal text-ink-500">({Number(x.marks)} mark{Number(x.marks) === 1 ? "" : "s"}{Number(x.negative) ? `, minus ${Number(x.negative)} if wrong` : ""})</span>}</p>
              <button type="button" className={`shrink-0 text-[12px] ${review.has(x.id) ? "font-medium text-[#7A4A00]" : "text-ink-500"} hover:underline`} onClick={() => flag(x.id)}>{review.has(x.id) ? "Marked for review" : "Mark for review"}</button>
            </div>
            {x.hint && <p className="text-[12px] text-ink-500">{x.hint}</p>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {x.image_url && <img src={x.image_url} alt={`Picture for question ${i + 1}`} className="max-h-72 rounded-sm border border-hair" draggable={false} />}
            <Answer q={x} i={i} value={answers[x.id]} put={put} type={type} attempt={attempt} set={(id, v) => { setAnswers((a) => ({ ...a, [id]: v })); setSaved((s) => new Set(s).add(id)); }} />
            {has(x.id) && !["short", "long", "file", "text", "number"].includes(x.kind) && <button type="button" className="text-[12px] text-ink-500 hover:underline" onClick={() => put(x.id, null)}>Clear my answer</button>}
          </CardBody></Card>
        </div>); })}
      <div className="flex flex-wrap gap-2">
        {t.one_per_page && cur > 0 && !t.no_back && <Button variant="ghost" disabled={pending} onClick={() => go(cur - 1)}>Previous</Button>}
        {t.one_per_page && cur < count - 1 && <Button variant="subtle" disabled={pending} onClick={() => {
          const q = qsAll[cur];
          if (q?.required && !has(q.id)) { setMsg({ ok: false, text: "This question is required: answer it to move on." }); return; }
          if (t.no_back && !confirm("Move on? You cannot come back to this question.")) return;
          go(cur + 1);
        }}>Next</Button>}
        {(!t.one_per_page || cur === count - 1 || !t.no_back) && <Button disabled={pending} onClick={askSubmit}>Submit the test</Button>}
      </div>
    </div>
  );
  return proctored ? <ProctorGuard testId={testId} attempt={attempt} info={pinfo} fullscreen={!!rules?.fullscreen} questionNo={cur + 1} onInfo={onInfo} onLost={setLost}>{body}</ProctorGuard> : body;
}

// one question's answer input, by kind; choices in the order this student was given
function Answer({ q, i, value, put, type, attempt, set }: { q: TakeQ; i: number; value: unknown; put: (id: number, v: unknown) => void; type: (id: number, v: unknown) => void; attempt: number; set: (id: number, v: unknown) => void }) {
  if (q.kind === "long") return <Textarea rows={12} maxLength={30000} aria-label={`Answer to question ${i + 1}`} placeholder="Your answer" defaultValue={(value as string) ?? ""} onChange={(e) => type(q.id, e.target.value)} />;
  if (q.kind === "file") return <FileAnswer attempt={attempt} question={q.id} value={value} onSaved={(v) => set(q.id, v)} />;
  const order = q.order ?? q.options.map((_, k) => k);
  if (q.kind === "single") return <div className="space-y-1">{order.map((k) => <label key={k} className="flex items-center gap-2 rounded-sm px-1 py-0.5 hover:bg-panel"><input type="radio" name={`q${q.id}`} checked={value === k} onChange={() => put(q.id, k)} />{q.options[k]}</label>)}</div>;
  if (q.kind === "multi") { const cur = (value as number[] | undefined) ?? []; return <div className="space-y-1">{order.map((k) => <label key={k} className="flex items-center gap-2 rounded-sm px-1 py-0.5 hover:bg-panel"><input type="checkbox" checked={cur.includes(k)} onChange={(e) => put(q.id, e.target.checked ? [...cur, k] : cur.filter((y) => y !== k))} />{q.options[k]}</label>)}</div>; }
  if (q.kind === "dropdown") return <Select className="w-72" aria-label={`Answer to question ${i + 1}`} value={value == null ? "" : String(value)} onChange={(e) => put(q.id, e.target.value === "" ? null : Number(e.target.value))}><option value="">Choose</option>{order.map((k) => <option key={k} value={k}>{q.options[k]}</option>)}</Select>;
  if (q.kind === "scale") {
    const lo = q.config?.min ?? 1, hi = q.config?.max ?? 5;
    return (<div className="flex flex-wrap items-end gap-3">{q.config?.low && <span className="text-[12px] text-ink-500">{q.config.low}</span>}
      {Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((v) => (
        <label key={v} className="flex flex-col items-center gap-0.5 text-[12px]"><span className="tabular">{v}</span><input type="radio" name={`q${q.id}`} aria-label={`${v}`} checked={value === v} onChange={() => put(q.id, v)} /></label>))}
      {q.config?.high && <span className="text-[12px] text-ink-500">{q.config.high}</span>}</div>);
  }
  if (q.kind === "grid") {
    const cur = (value as (number | null)[] | undefined) ?? (q.config?.rows ?? []).map(() => null);
    return (<div className="overflow-x-auto"><table className="text-[13px]"><thead><tr><th />{q.options.map((o, c) => <th key={c} className="px-2 text-[12px] font-normal text-ink-700">{o}</th>)}</tr></thead>
      <tbody>{(q.config?.rows ?? []).map((row, r) => (
        <tr key={r} className="border-t border-hair"><td className="py-1 pr-3">{row}</td>{q.options.map((o, c) => (
          <td key={c} className="px-2 text-center"><input type="radio" name={`q${q.id}-${r}`} aria-label={`${row}: ${o}`} checked={cur[r] === c} onChange={() => { const n = [...cur]; n[r] = c; put(q.id, n); }} /></td>))}</tr>))}</tbody></table></div>);
  }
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
    : q.kind === "grid" && Array.isArray(v) ? (v as (number | null)[]).map((c, r) => `${(q as { config?: QConfig }).config?.rows?.[r] ?? r + 1}: ${c == null ? "-" : q.options[c]}`).join("; ")
    : q.kind === "truefalse" ? (v ? "True" : "False") : q.kind === "number" ? String((v as { value?: number }).value ?? v) : q.kind === "text" && Array.isArray(v) ? (v as string[]).join(" or ") : String(v);
  if (r.held) return <p className="text-[13px] text-ink-700">Submitted. The results are shown when they are released.</p>;
  const passed = r.pass_marks != null && r.score != null && !r.to_mark ? Number(r.score) >= Number(r.pass_marks) : null;
  return (
    <div className="space-y-2 text-[13px]">
      <p className="text-[14px]">Score: <b>{r.score != null ? Number(r.score) : "-"}</b>{r.total != null ? ` of ${Number(r.total)}` : ""}{r.to_mark ? ` ${r.to_mark} written answer${r.to_mark === 1 ? "" : "s"} to mark` : ""}
        {passed != null && <span className={`ml-2 font-semibold ${passed ? "text-up" : "text-down"}`}>{passed ? "Passed" : "Not passed"} (pass mark {Number(r.pass_marks)})</span>}
        {canMark && r.leaves > 0 && <span className="ml-2 text-[#7A4A00]">left the test page {r.leaves} time{r.leaves === 1 ? "" : "s"}</span>}</p>
      <Note m={msg} />
      {!r.answers_shown && <p className="text-ink-500">Correct answers are not shown.</p>}
      {r.questions?.map((q, i) => (
        <div key={q.id} className="rounded-sm border border-hair bg-white p-3">
          <p className="font-medium">{i + 1}. {q.prompt}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {q.image_url && <img src={q.image_url} alt={`Picture for question ${i + 1}`} className="my-1 max-h-48 rounded-sm border border-hair" />}
          {q.kind === "file" ? <p>Answer given: {q.given && typeof q.given === "object" ? <AnswerFileLink attempt={attemptId} question={q.id} name={(q.given as { name?: string }).name} /> : "No file"}</p>
            : <p className="whitespace-pre-wrap">Answer given: {show(q, q.given)}</p>}
          {!["short", "long", "file"].includes(q.kind) && q.answer != null && <p className="text-ink-700">Correct: {show(q, q.answer)}</p>}
          {q.feedback && <p className="mt-1 rounded-sm bg-panel px-2 py-1 text-ink-700">{q.feedback}</p>}
          <p className={q.got == null ? "text-ink-500" : Number(q.got) > 0 ? "text-up" : "text-down"}>{q.got == null ? "Not marked yet" : `${Number(q.got)} of ${Number(q.marks)}`}</p>
          {canMark && ["short", "long", "file"].includes(q.kind) && <div className="mt-1 flex items-center gap-2"><Input className="h-8 w-20" aria-label={`Marks for question ${i + 1}`} value={marks[q.id] ?? (q.got != null ? String(q.got) : "")} onChange={(e) => setMarks({ ...marks, [q.id]: e.target.value })} />
            <span className="text-ink-500">of {Number(q.marks)}</span>
            <Button size="sm" disabled={pending || !(marks[q.id] ?? "").trim() || !Number.isFinite(Number(marks[q.id])) || Number(marks[q.id]) < 0 || Number(marks[q.id]) > Number(q.marks)} onClick={() => start(async () => { const x = await markShort(attemptId, q.id, Number(marks[q.id])); setMsg(x.ok ? { ok: true, text: x.message ?? "" } : { ok: false, text: x.error }); if (x.ok) load(); })}>Save marks</Button></div>}
        </div>))}
    </div>
  );
}

// The summary of responses: the scores, then each question with how the class answered it.
export function TestSummary({ testId, survey = false }: { testId: number; survey?: boolean }) {
  const [s, setS] = useState<Summary | null | undefined>(undefined);
  useEffect(() => { void testSummary(testId).then(setS); }, [testId]);
  if (s === undefined) return <p className="text-[13px] text-ink-500">Loading…</p>;
  if (!s || !s.responses) return <p className="text-[13px] text-ink-500">No responses yet.</p>;
  if ((s as Summary & { hidden?: boolean }).hidden) return <p className="text-[13px] text-ink-700">{s.responses} response{s.responses === 1 ? "" : "s"} so far. The summary shows from 5 responses.</p>;
  const top = Math.max(...s.scores.map(([, t]) => Number(t) || 0), 1);
  const bands = Array.from({ length: 10 }, (_, b) => s.scores.filter(([sc]) => Math.min(9, Math.floor((Number(sc) / top) * 10)) === b).length);
  const peak = Math.max(...bands, 1);
  const bar = (n: number, of: number, good = false) => (
    <span className="flex items-center gap-2"><span className="h-3 flex-1 rounded-sm bg-panel"><span className={`block h-3 rounded-sm ${good ? "bg-up" : "bg-[#c8102e]"}`} style={{ width: `${of ? (100 * n) / of : 0}%` }} /></span><span className="w-16 text-right tabular text-ink-700">{n} ({of ? Math.round((100 * n) / of) : 0}%)</span></span>);
  return (
    <div className="space-y-3 text-[13px]">
      <Card><CardBody className="space-y-3">
        <div className="flex flex-wrap gap-6">
          {[["Responses", s.responses], ...(survey ? [] : [["Average", s.average], ["Highest", s.highest], ["Lowest", s.lowest]]), ...(s.pass_marks != null && !survey ? [["Passed", `${s.passed ?? 0} of ${s.responses}`]] : [])].map(([l, v]) => (
            <div key={String(l)}><p className="text-[12px] text-ink-500">{l}</p><p className="text-[20px] font-semibold tabular text-ink-900">{v == null ? "-" : typeof v === "number" ? Number(v) : v}</p></div>))}
        </div>
        {!survey && <div><p className="mb-1 text-[12px] text-ink-500">Scores (share of the marks)</p>
          <div className="flex h-24 items-end gap-1" role="img" aria-label="How the scores are spread">{bands.map((n, b) => (
            <div key={b} className="flex flex-1 flex-col items-center gap-0.5"><span className="text-[10px] tabular text-ink-500">{n || ""}</span><span className="w-full rounded-t-sm bg-[#c8102e]" style={{ height: `${(70 * n) / peak}px` }} /><span className="text-[10px] tabular text-ink-500">{b * 10}%</span></div>))}</div></div>}
      </CardBody></Card>
      {s.questions.map((q, i) => {
        const correct = (k: number) => (q.kind === "multi" ? ((q.answer as number[]) ?? []).includes(k) : Number(q.answer) === k);
        return (
          <Card key={q.id}><CardBody className="space-y-2">
            <p className="font-medium text-ink-900">{i + 1}. {q.prompt}</p>
            <p className="text-[12px] text-ink-500">{q.answered} of {q.seen} answered{survey || Number(q.marks) === 0 ? "" : q.kind === "short" ? ` average ${q.average ?? "-"} of ${Number(q.marks)}` : ` ${q.full} got full marks (${q.seen ? Math.round((100 * q.full) / q.seen) : 0}%)`}</p>
            {q.choices && CHOICE(q.kind as Kind) && <div className="space-y-1">{q.options.map((o, k) => (
              <div key={k} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-2"><span className={correct(k) ? "font-medium text-up" : ""}>{o}{correct(k) ? " ✓" : ""}</span>{bar(Number(q.choices![k] ?? 0), q.seen, correct(k))}</div>))}</div>}
            {q.choices && q.kind === "scale" && <div className="space-y-1">{(q.choices as number[]).map((n, k) => { const v = (q.config?.min ?? 1) + k; return (
              <div key={k} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-2"><span className={q.answer === v ? "font-medium text-up" : ""}>{v}{k === 0 && q.config?.low ? ` (${q.config.low})` : ""}{v === q.config?.max && q.config?.high ? ` (${q.config.high})` : ""}</span>{bar(n, q.seen, q.answer === v)}</div>); })}</div>}
            {q.choices && q.kind === "grid" && <div className="overflow-x-auto"><table className="text-[12px]"><thead><tr><th />{q.options.map((o, c) => <th key={c} className="px-2 font-normal text-ink-700">{o}</th>)}</tr></thead>
              <tbody>{(q.choices as number[][]).map((row, r) => (
                <tr key={r} className="border-t border-hair"><td className="py-1 pr-3">{q.config?.rows?.[r]}</td>{row.map((n, c) => {
                  const ok = Array.isArray(q.answer) && (q.answer as number[])[r] === c;
                  return <td key={c} className={`px-2 text-center tabular ${ok ? "font-semibold text-up" : ""}`}>{n}</td>; })}</tr>))}</tbody></table></div>}
            {q.choices && q.kind === "truefalse" && <div className="space-y-1">{["True", "False"].map((o, k) => (
              <div key={o} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-2"><span className={(q.answer === true) === (k === 0) ? "font-medium text-up" : ""}>{o}</span>{bar(Number(q.choices![k] ?? 0), q.seen, (q.answer === true) === (k === 0))}</div>))}</div>}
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

const ago = (iso: string | null) => { if (!iso) return ""; const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
const mins = (sec: number | null) => (sec == null ? "" : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`);
const EVENT: Record<string, string> = { start: "Started", resume: "Opened again", leave: "Left the test page", return: "Came back to the page", outside: "Went outside the exam area", inside: "Back inside the exam area",
  auto_submit: "Submitted automatically", submit: "Submitted", location_off: "Location stopped" };
const device = (ua: string | null) => !ua ? "" : /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android phone" : /Windows/.test(ua) ? "Windows computer" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux computer" : "Other device";

// Watching a test: live for the subject's teachers and the invigilators (refreshes every 15 seconds); the summary per
// student for the examinations department. Each row opens the student's timeline.
export function TestMonitor({ testId, title, live, locationMode, survey = false }: { testId: number; title: string; live: boolean; locationMode: string; survey?: boolean }) {
  const [rows, setRows] = useState<MonitorRow[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [timelines, setTimelines] = useState<Record<number, { at: string; kind: string; data: Record<string, unknown> }[]>>({});
  const events = open ? timelines[open] ?? [] : [];
  const [filter, setFilter] = useState("all");
  const [, tick] = useState(0);
  useEffect(() => {
    let stop = false;
    const load = () => void monitorTest(testId).then((r) => { if (!stop) setRows(r ?? []); });
    load();
    if (!live) return () => { stop = true; };
    const h = setInterval(() => { if (document.visibilityState === "visible") load(); tick((n) => n + 1); }, 15000);
    return () => { stop = true; clearInterval(h); };
  }, [testId, live]);
  useEffect(() => { if (open) void testEvents(open).then((e) => setTimelines((m) => ({ ...m, [open]: e }))); }, [open]);
  if (!rows) return <p className="text-[13px] text-ink-500">Loading…</p>;
  const loc = locationMode !== "off";
  const count = (f: (r: MonitorRow) => boolean) => rows.filter(f).length;
  const groups: [string, string, (r: MonitorRow) => boolean][] = [
    ["all", "All", () => true], ["not_started", "Not started", (r) => r.status === "not_started"], ["in_progress", "Writing now", (r) => r.status === "in_progress"],
    ["submitted", "Submitted", (r) => r.status === "submitted"], ["offline", "Not seen for a while", (r) => r.status === "in_progress" && !r.online],
    ["left", "Left the page", (r) => (r.leaves ?? 0) > 0], ...(loc ? [["outside", "Outside the area", (r: MonitorRow) => r.inside === false || (r.outside_count ?? 0) > 0 || r.start_inside === false] as [string, string, (r: MonitorRow) => boolean]] : []),
  ];
  const shown = rows.filter(groups.find((g) => g[0] === filter)?.[2] ?? (() => true));
  const csv = () => {
    const esc = (v: unknown) => { let x = v == null ? "" : String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const head = ["Student", "Roll", "Section", "Status", "Started", "Submitted", "Time taken (min)", "Answered", "Questions", "Left the page", "Times outside the area", "Started inside the area", "Distance outside (m)", "Network address", "Device", "Score", "Out of", "Submitted automatically"];
    const lines = rows.map((r) => [r.student_name, r.roll_no, r.section, r.status.replace("_", " "), r.started_at ? new Date(r.started_at).toLocaleString("en-IN") : "", r.submitted_at ? new Date(r.submitted_at).toLocaleString("en-IN") : "",
      r.seconds_used != null ? (r.seconds_used / 60).toFixed(1) : "", r.answered, r.questions, r.leaves, r.outside_count, r.start_inside == null ? "" : r.start_inside ? "yes" : "no", r.start_dist, r.ip, device(r.device), r.score, r.total,
      r.auto_reason === "time" ? "time up" : r.auto_reason === "leaves" ? "left the page too often" : ""].map(esc).join(","));
    const blob = new Blob(["\ufeff" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${title.replace(/[^\w\- ]+/g, "").trim() || "test"} - students.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-1.5">{groups.map(([k, l, f]) => (
        <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-sm border px-2.5 py-1 ${filter === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l} ({count(f)})</button>))}
        <span className="ml-auto flex items-center gap-2 text-[12px] text-ink-500">{live ? "Live: refreshes every 15 seconds" : "Summary"}<Button size="sm" variant="ghost" onClick={csv}>Download as a spreadsheet</Button></span></div>
      <Card><CardBody className="overflow-x-auto p-0">
        <table className="w-full min-w-[56rem]"><thead><tr className="text-left text-[12px] text-ink-500">
          <th className="px-3 py-2 font-normal">Student</th><th className="px-2 font-normal">Status</th>{live && <th className="px-2 font-normal">On question</th>}<th className="px-2 font-normal">Answered</th>
          <th className="px-2 font-normal">Time taken</th><th className="px-2 font-normal">Left the page</th>{loc && <th className="px-2 font-normal">Location</th>}<th className="px-2 font-normal">Device</th>{!survey && <th className="px-2 font-normal">Score</th>}</tr></thead>
          <tbody>{shown.map((r) => (<Fragment key={r.student_id}>
            <tr key={r.student_id} className={`border-t border-hair ${r.attempt_id ? "cursor-pointer hover:bg-panel" : ""}`} onClick={() => r.attempt_id && setOpen(open === r.attempt_id ? null : r.attempt_id)}>
              <td className="px-3 py-1.5"><b>{r.student_name}</b><span className="block text-[11px] text-ink-500">{r.section}{r.roll_no ? ` roll ${r.roll_no}` : ""}{r.attempts > 1 ? ` attempt ${r.attempt_no}` : ""}</span></td>
              <td className="px-2">{r.status === "not_started" ? <span className="text-ink-500">not started</span> : r.status === "submitted"
                ? <span className="text-up">submitted{r.auto_reason ? <span className="text-[#7A4A00]"> ({r.auto_reason === "time" ? "time up" : "left too often"})</span> : null}</span>
                : <span className={r.online ? "font-medium text-[#2a5ee0]" : "text-[#7A4A00]"}>{r.online ? (r.on_page ? "writing" : "page in background") : `not seen ${ago(r.last_seen)}`}</span>}</td>
              {live && <td className="px-2 tabular">{r.status === "in_progress" && r.viewing ? `${r.viewing} of ${r.questions}` : ""}</td>}
              <td className="px-2 tabular">{r.attempt_id ? `${r.answered ?? 0} of ${r.questions ?? 0}` : ""}</td>
              <td className="px-2 tabular">{mins(r.seconds_used)}</td>
              <td className={`px-2 tabular ${(r.leaves ?? 0) > 0 ? "font-medium text-[#7A4A00]" : ""}`}>{r.attempt_id ? `${r.leaves ?? 0}×` : ""}</td>
              {loc && <td className="px-2">{!r.attempt_id ? "" : (r as MonitorRow & { loc_off?: boolean }).loc_off && r.status === "in_progress" ? <span className="text-[#7A4A00]">location not shared since {ago((r as MonitorRow & { loc_at?: string | null }).loc_at ?? r.started_at)}</span>
                : r.inside == null && r.start_inside == null ? <span className="text-ink-500">not shared</span>
                : <span className={r.inside === false || (r.outside_count ?? 0) > 0 ? "text-down" : "text-up"}>{r.inside === false ? `outside (${r.dist ?? "?"} m)` : "inside"}{(r.outside_count ?? 0) > 0 ? ` went out ${r.outside_count}×` : ""}</span>}
                {r.lat != null && r.lng != null && <a href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=17/${r.lat}/${r.lng}`} target="_blank" rel="noopener noreferrer" className="ml-1 text-[11px] text-[#2a5ee0] hover:underline" onClick={(e) => e.stopPropagation()}>map</a>}</td>}
              <td className="px-2 text-[12px] text-ink-700">{device(r.device)}</td>
              {!survey && <td className="px-2 tabular">{r.status === "submitted" && r.score != null ? `${Number(r.score)} / ${Number(r.total)}` : ""}</td>}
            </tr>
            {open === r.attempt_id && <tr key={`${r.student_id}-t`} className="bg-panel"><td colSpan={9} className="px-3 py-2">
              <p className="mb-1 text-[12px] text-ink-500">Started {r.started_at ? new Date(r.started_at).toLocaleString("en-IN") : ""}{r.ip ? ` network address ${r.ip}` : ""}{r.accuracy != null ? ` location accurate to about ${r.accuracy} m` : ""}</p>
              <ol className="space-y-0.5">{events.map((e, k) => <li key={k} className="flex gap-3"><span className="w-20 shrink-0 tabular text-ink-500">{new Date(e.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                <span>{EVENT[e.kind] ?? e.kind}{e.data?.dist != null && e.kind === "outside" ? ` (${String(e.data.dist)} m outside${e.data.zone ? ` ${String(e.data.zone)}` : ""})` : ""}{e.data?.count != null ? ` (${String(e.data.count)}×)` : ""}{e.kind === "start" && e.data?.inside === false ? " outside the area" : ""}</span></li>)}</ol>
            </td></tr>}
          </Fragment>))}</tbody></table>
      </CardBody></Card>
      {live && <p className="text-[12px] text-ink-500">&quot;Not seen for a while&quot; means no sign for over a minute: page closed, offline or phone locked. Location can be off by some metres.</p>}
    </div>
  );
}
