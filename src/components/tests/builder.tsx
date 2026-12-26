"use client";
// Making a test or a survey: title, who and when, then the questions. The settings stand beside them, each with what it is now, and
// open at the side.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ProctorSettings, rulesFrom, rulesOut, type RulesDraft } from "@/components/proctor/panel";
import { BankPicker } from "@/components/tests/bank";
import { InvigilatorPicker } from "@/components/tests/university-tests";
import { usePanelOpen } from "@/components/student/record-list";
import { bankFromTest, type BankQ } from "@/app/dashboard/tests/proctor-actions";
import { saveTest, publishTest, copyTest, signTestImage, setTestRoom, setTestPractice, type QuestionIn, type TestIn, type Kind, type QConfig } from "@/app/dashboard/tests/actions";
import { Btn, Fld, IconBtn, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Checkbox, Choices, Icon, SidePanel } from "@/ui/kit";

type Msg = { ok: boolean; text: string } | null;
type Panel = "taking" | "rules" | "place" | "pools" | "people" | "room" | "bank";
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

// a grid's keys are per row: when rows are added or removed, each key follows its row's text; while a row is being
// retyped (same number of rows) keys stay by position
function gridKeysForRows(before: string, after: string, keys: number[]): number[] {
  const a = before.split("\n").map((x) => x.trim()).filter(Boolean), b = after.split("\n").map((x) => x.trim()).filter(Boolean);
  if (a.length === b.length) return keys;
  return b.map((row) => { const j = a.indexOf(row); return j >= 0 ? keys[j] : (undefined as unknown as number); });
}

export function TestBuilder({ pairs, initial, survey = false, zones = [], staff = [] }: { pairs: Pair[]; initial?: (Initial & { kind?: string; anonymous?: boolean; location_mode?: string; zone_ids?: number[]; invigilators?: number[];
    exam_paper_id?: number | null; pool_picks?: Record<string, number>; room?: boolean; practice?: boolean; practice_limit?: number | null }) | null;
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
  // 1142: a practice test. The database holds its rules; the page only hides what does not apply.
  const [prac, setPrac] = useState(!!initial?.practice);
  const [tries, setTries] = useState(initial?.practice_limit != null ? String(initial.practice_limit) : "");
  const practice = prac && !isSurvey;
  const [invig, setInvig] = useState<number[]>(initial?.invigilators ?? []);
  const [room, setRoom] = useState(!!initial?.room);   // 0845: the exam room
  const [qs, setQs] = useState<QDraft[]>(initial?.questions?.length ? initial.questions.map(fromSaved) : [blankQ()]);
  const [rules, setRules] = useState<RulesDraft>(rulesFrom(initial as never));
  const [picks, setPicks] = useState<Record<string, string>>(Object.fromEntries(Object.entries(initial?.pool_picks ?? {}).map(([k, v]) => [k, String(v)])));
  const [panel, setPanel] = usePanelOpen<Panel>(null);
  const shut = () => setPanel(null);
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
    if (practice && qs.some((q) => ["short", "long", "file"].includes(q.kind))) { setMsg({ ok: false, text: "A practice test marks itself: remove the questions you would have to mark." }); return; }
    // turning practice off comes before saving (the practice rules would undo the settings); turning it on comes after
    if (initial?.practice && !practice) { const off = await setTestPractice(initial.id, false, null); if (!off.ok) { setMsg({ ok: false, text: off.error }); return; } }
    const r = await saveTest(initial?.id ?? null, { subject_id: f.subject_id, section_ids: f.section_ids, title: f.title, instructions: f.instructions, opens_at: fromLocal(f.opens), closes_at: fromLocal(f.closes),
      minutes: Number(f.minutes), attempts: practice ? 1 : Number(f.attempts) || 1, shuffle: f.shuffle, show_answers: f.show_answers, questions: build(),
      shuffle_options: f.shuffle_options, one_per_page: f.one_per_page, no_back: f.one_per_page && f.no_back, access_code: f.access_code.trim() || null,
      max_leaves: num(f.max_leaves), pass_marks: isSurvey ? null : num(f.pass_marks), pick_count: num(f.pick_count), done_message: f.done_message,
      kind: f.kind, anonymous: isSurvey && f.anonymous, location_mode: practice ? "off" : f.location_mode, zone_ids: f.zone_ids, ...rulesOut(rules),
      pool_picks: Object.fromEntries(pools.filter((p) => Number(picks[p]) > 0).map((p) => [p, Number(picks[p])])) });
    if (r.ok && practice) {
      const set = await setTestPractice(r.data, true, num(tries));
      if (!set.ok) { setMsg({ ok: false, text: `Saved as an ordinary test. ${set.error}` }); if (!initial) router.push(`/dashboard/tests?edit=${r.data}`); return; }
    }
    setMsg(r.ok ? { ok: true, text: `${r.message}${initial?.published ? "" : " Publish it when ready."}` } : { ok: false, text: r.error });
    if (r.ok && !initial) router.push(`/dashboard/tests?edit=${r.data}`); else if (r.ok) router.refresh();
  });
  const chk = (label: string, key: "shuffle" | "shuffle_options" | "one_per_page" | "no_back", disabled = false) => <Checkbox label={label} disabled={disabled} checked={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.checked })} />;
  const word = isSurvey ? "survey" : "test", marked = !isSurvey;
  const on = (...x: (string | false | null | undefined)[]) => x.filter(Boolean).join(", ");
  const say = (r: { ok: true; message?: string } | { ok: false; error: string }) => setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error });
  const settings: { key: Panel; title: string; now: string }[] = ([
    { key: "taking", title: "How it is taken", now: on(f.shuffle && "Questions shuffled", f.shuffle_options && "Choices shuffled", f.one_per_page && "One question at a time", f.pick_count && `${f.pick_count} questions each`, f.access_code && "Access code") || "All questions, in order" },
    { key: "rules", title: marked ? "Results and proctoring" : "Rules and proctoring", now: on(marked && (rules.results_mode === "manual" ? "Results held" : "Results at once"), rules.proctor && "Proctored", rules.allowed_ips.trim() && "Chosen networks") || "Not proctored" },
    { key: "place", title: "Where it is taken", now: f.location_mode === "off" ? "Anywhere" : f.location_mode === "record" ? "Anywhere, location recorded" : "Inside the exam areas" },
    ...(pools.length ? [{ key: "pools" as const, title: "Question pools", now: pools.join(", ") }] : []),
    ...(initial ? [{ key: "people" as const, title: "Invigilators", now: invig.length ? `${invig.length} chosen` : "None yet" }] : []),
    ...(initial && !survey ? [{ key: "room" as const, title: "Exam room", now: room ? "On, for a large exam" : "Off" }] : []),
  ] as { key: Panel; title: string; now: string }[]).filter((x) => !practice || x.key === "taking" || x.key === "pools");
  return (
    <div>
      <PageHead title={initial ? (isSurvey ? "Edit survey" : "Edit test") : isSurvey ? "New survey" : "New test"} back={{ href: "/dashboard/tests", label: "Tests" }}>
        {initial && <Btn disabled={pending} onClick={() => start(async () => { const r = await copyTest(initial.id); if (r.ok) router.push(`/dashboard/tests?edit=${r.data}`); else setMsg({ ok: false, text: r.error }); })}>Make a copy</Btn>}
        {initial && <Btn disabled={pending} onClick={() => start(async () => { say(await publishTest(initial.id, !initial.published)); router.refresh(); })}>{initial.published ? "Hide from students" : "Publish to students"}</Btn>}
        <Btn kind="primary" disabled={pending || uploading !== null} onClick={save}>{pending ? "Saving" : `Save the ${word}`}</Btn>
      </PageHead>
      {msg && <div className="mb-4"><Note ok={msg.ok}>{msg.text}</Note></div>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <section className="space-y-5 rounded-[8px] bg-panel p-5">
            <Fld label={isSurvey ? "Survey title" : "Test title"} htmlFor="tb-title"><Input required id="tb-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
            <Fld label="Instructions for students" htmlFor="tb-inst"><Textarea id="tb-inst" rows={2} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Fld>
            {!locked && <Choices label="Kind" value={f.kind} onChange={([v]) => setF({ ...f, kind: v as "test" | "survey" })} options={[{ value: "test", label: "Test or quiz, with marks" }, { value: "survey", label: "Survey, without marks" }]} />}
            {!isSurvey && !initial?.exam_paper_id && <Checkbox label="Practice test" help="Students can try it again and again and see the right answers. It does not count for marks." checked={prac} disabled={locked} onChange={(e) => setPrac(e.target.checked)} />}
            {isSurvey && <Checkbox label="Anonymous" help="Staff see who responded, never who answered what." checked={f.anonymous} disabled={locked} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} />}
          </section>
          <section className="space-y-5 rounded-[8px] bg-panel p-5">
            <h2 className="text-[16px] font-semibold">Who and when</h2>
            <Fld label="Subject" htmlFor="tb-sub"><Select required id="tb-sub" value={f.subject_id} onChange={(e) => setF({ ...f, subject_id: Number(e.target.value), section_ids: [] })}>{subjects.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></Fld>
            <Fld label="Sections"><Choices many label="Sections" value={f.section_ids.map(String)} onChange={(v) => setF({ ...f, section_ids: v.map(Number) })} options={sections.map((s) => ({ value: String(s.section_id), label: s.label }))} /></Fld>
            <div className="grid gap-4 sm:grid-cols-2">
              <Fld label="Opens" htmlFor="tb-open"><Input required id="tb-open" type="datetime-local" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></Fld>
              <Fld label="Closes" htmlFor="tb-close"><Input required id="tb-close" type="datetime-local" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></Fld>
              <Fld label="Time limit in minutes" hint="Starts when the student opens it" htmlFor="tb-min"><Input required id="tb-min" inputMode="numeric" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Fld>
              {practice ? <Fld label="Tries allowed" hint="Empty: any number" htmlFor="tb-tries"><Input id="tb-tries" inputMode="numeric" value={tries} onChange={(e) => setTries(e.target.value)} /></Fld>
                : <Fld label="Attempts" htmlFor="tb-att"><Input id="tb-att" inputMode="numeric" value={f.attempts} onChange={(e) => setF({ ...f, attempts: e.target.value })} /></Fld>}
            </div>
          </section>

          <h2 className="t-h2 pt-4">{qs.length} question{qs.length === 1 ? "" : "s"}{marked ? `, ${total} marks` : ""}</h2>
          {locked && <Note ok={false}>Students have started, so the questions are locked. Timing, sections and settings can still change.</Note>}
          {qs.map((q, i) => (
            <Question key={q.key} q={q} i={i} last={i === qs.length - 1} only={qs.length === 1} marked={marked} locked={locked} uploading={uploading === q.key} set={(patch) => setQ(q.key, patch)} upload={(file) => void upload(q.key, file)} move={(d) => move(i, d)}
              duplicate={() => setQs((all) => [...all.slice(0, i + 1), { ...q, key: seq++, section: false }, ...all.slice(i + 1)])} remove={() => setQs((all) => all.filter((x) => x.key !== q.key))} />
          ))}
          <div className="flex flex-wrap gap-2">
            {!locked && <Btn icon="new" onClick={() => setQs([...qs, blankQ(qs[qs.length - 1]?.kind ?? "single")])}>Add a question</Btn>}
            {!locked && marked && <Btn onClick={() => setPanel("bank")}>Add from the question bank</Btn>}
            {initial && marked && <Btn disabled={pending} onClick={() => start(async () => say(await bankFromTest(initial.id, "")))}>Save questions to the bank</Btn>}
          </div>
        </div>

        <aside aria-label="Settings" className="rounded-[8px] bg-panel p-3 lg:sticky lg:top-4">
          <h2 className="px-2 pb-2 pt-1 text-[16px] font-semibold">Settings</h2>
          <ul className="space-y-2">{settings.map((x) => (
            <li key={x.key}><button type="button" className="flex min-h-[46px] w-full items-center gap-3 rounded-[8px] bg-white px-4 py-2.5 text-left hover:bg-[var(--k-onh)]" onClick={() => setPanel(x.key)}>
              <span className="min-w-0 flex-1"><b className="block font-semibold">{x.title}</b><span className="block break-words">{x.now}</span></span><Icon name="caret-right" size={14} /></button></li>
          ))}</ul>
        </aside>
      </div>

      <SidePanel open={panel === "taking"} onClose={shut} title="How it is taken">
        <div className="space-y-5">
          <div className="space-y-1">
            {chk("Shuffle the questions for each student", "shuffle")}
            {chk("Shuffle the choices in each question", "shuffle_options")}
            {chk("One question at a time", "one_per_page")}
            {chk("No going back to earlier questions", "no_back", !f.one_per_page)}
          </div>
          <Fld label="Questions for each student" hint="Picked at random. Empty: all of them" htmlFor="tb-pick"><Input id="tb-pick" inputMode="numeric" value={f.pick_count} onChange={(e) => setF({ ...f, pick_count: e.target.value })} /></Fld>
          <Fld label="Access code" hint="Asked before the test opens" htmlFor="tb-code"><Input id="tb-code" value={f.access_code} onChange={(e) => setF({ ...f, access_code: e.target.value })} /></Fld>
          {!practice && <Fld label="Submit after leaving the page this many times" hint="Every change of tab or app is counted. Empty: never" htmlFor="tb-leave"><Input id="tb-leave" inputMode="numeric" value={f.max_leaves} onChange={(e) => setF({ ...f, max_leaves: e.target.value })} /></Fld>}
          {marked && <Fld label="Pass marks" hint={f.pick_count ? "Of the marks each student is given" : `Of ${total}`} htmlFor="tb-pass"><Input id="tb-pass" inputMode="decimal" value={f.pass_marks} onChange={(e) => setF({ ...f, pass_marks: e.target.value })} /></Fld>}
          {marked && !practice && <Fld label="Correct answers are shown"><Choices label="Correct answers are shown" value={f.show_answers} onChange={([v]) => setF({ ...f, show_answers: v })} options={[{ value: "after_close", label: "After the test closes" }, { value: "after_submit", label: "Right after submitting" }, { value: "never", label: "Never" }]} /></Fld>}
          <Fld label="Message after submitting" htmlFor="tb-done"><Input id="tb-done" value={f.done_message} onChange={(e) => setF({ ...f, done_message: e.target.value })} /></Fld>
        </div>
      </SidePanel>
      <SidePanel open={panel === "rules"} onClose={shut} title={marked ? "Results and proctoring" : "Rules and proctoring"}><ProctorSettings r={rules} set={setRules} survey={isSurvey} /></SidePanel>
      <SidePanel open={panel === "place"} onClose={shut} title="Where it is taken">
        <div className="space-y-5">
          <Choices label="Where it is taken" value={f.location_mode} onChange={([v]) => setF({ ...f, location_mode: v as typeof f.location_mode })} options={[{ value: "off", label: "Anywhere, location not asked" }, { value: "record", label: "Anywhere, and record where each student is" }, ...(zones.length ? [{ value: "inside", label: "Only inside the exam areas" }] : [])]} />
          {!zones.length && <p>No exam areas yet. They are added in Settings, Exam areas.</p>}
          {f.location_mode !== "off" && zones.length > 0 && <Fld label="Areas" hint="None ticked: any area of the campus"><Choices many label="Areas" value={f.zone_ids.map(String)} onChange={(v) => setF({ ...f, zone_ids: v.map(Number) })} options={zones.map((z) => ({ value: String(z.id), label: `${z.name} (${z.radius_m >= 1000 ? `${z.radius_m / 1000} km` : `${z.radius_m} m`})` }))} /></Fld>}
          {f.location_mode !== "off" && <p>Location is checked at the start and every half minute. The teacher and the invigilators see who leaves the area. It can be off by some metres or faked, so it is a check and not proof.</p>}
        </div>
      </SidePanel>
      <SidePanel open={panel === "pools"} onClose={shut} title="Question pools">
        <div className="space-y-5">
          <p>Each student gets this many from a pool, at random. Questions outside a pool go to everyone.</p>
          {pools.map((p) => { const n = qs.filter((q) => q.pool.trim() === p).length; return <Fld key={p} label={p} hint={`Of ${n}. Empty: all of them`} htmlFor={`tb-pool-${p}`}><Input id={`tb-pool-${p}`} inputMode="numeric" value={picks[p] ?? ""} onChange={(e) => setPicks({ ...picks, [p]: e.target.value })} /></Fld>; })}
        </div>
      </SidePanel>
      {initial && <SidePanel open={panel === "people"} onClose={shut} title="Invigilators"><InvigilatorPicker testId={initial.id} staff={staff} initial={invig} onSaved={setInvig} /></SidePanel>}
      {initial && <SidePanel open={panel === "room"} onClose={shut} title="Exam room">
        <div className="space-y-4">
          <Checkbox label="Run this exam through the exam room" checked={room} disabled={pending} onChange={(e) => { const v = e.target.checked; start(async () => { const r = await setTestRoom(initial.id, v); if (r.ok) setRoom(v); say(r); }); }} />
          <p>For an exam that hundreds or thousands of students take at the same time. Students who press Start together are let in a few at a time, and an answer shows as saved only once it is stored. The rules, the timer and what invigilators see stay the same.</p>
          {msg && <Note ok={msg.ok}>{msg.text}</Note>}
        </div>
      </SidePanel>}
      <SidePanel open={panel === "bank" && !locked} onClose={shut} title="Add from the question bank">
        <BankPicker subjectId={f.subject_id} onAdd={(bq, pool) => {
          setQs((all) => [...all.filter((q) => q.prompt.trim()), ...bq.map((b) => fromBank(b, pool))]);
          shut(); setMsg({ ok: true, text: `${bq.length} question${bq.length === 1 ? "" : "s"} added from the bank. Save the test to keep them.` });
        }} />
      </SidePanel>
    </div>
  );
}

// One question: what is asked, its answers with the correct one ticked, its marks. Seldom used parts stay behind "More".
function Question({ q, i, last, only, marked, locked, uploading, set, upload, move, duplicate, remove }: {
  q: QDraft; i: number; last: boolean; only: boolean; marked: boolean; locked: boolean; uploading: boolean; set: (patch: Partial<QDraft>) => void; upload: (f: File) => void; move: (d: number) => void; duplicate: () => void; remove: () => void;
}) {
  const n = i + 1, id = `q${q.key}`, rows = q.rows.split("\n").map((x) => x.trim()).filter(Boolean), grid = q.kind === "grid";
  const hand = { short: "You mark it after the test.", long: "Up to 30,000 characters. You mark it after the test.", file: "Students upload a PDF or picture of up to 10 MB. You mark it after the test." } as Partial<Record<Kind, string>>;
  return (
    <section aria-label={`Question ${n}`} className="space-y-5 rounded-[8px] bg-panel p-5">
      {q.section && <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="A new part starts here" htmlFor={`${id}-st`}><Input id={`${id}-st`} disabled={locked} placeholder="Part A" value={q.section_title} onChange={(e) => set({ section_title: e.target.value })} /></Fld>
        <Fld label="About this part" htmlFor={`${id}-sn`}><Input id={`${id}-sn`} disabled={locked} value={q.section_note} onChange={(e) => set({ section_note: e.target.value })} /></Fld>
      </div>}
      <div className="flex items-center gap-1">
        <h3 className="mr-auto text-[16px] font-semibold">Question {n}</h3>
        {!locked && <>
          <IconBtn icon="arrow-up" label={`Move question ${n} up`} disabled={i === 0} onClick={() => move(-1)} />
          <IconBtn icon="arrow-down" label={`Move question ${n} down`} disabled={last} onClick={() => move(1)} />
          <IconBtn icon="copy" label={`Duplicate question ${n}`} onClick={duplicate} />
          {!only && <IconBtn icon="trash" label={`Delete question ${n}`} onClick={remove} />}
        </>}
      </div>
      <Fld label="Question" htmlFor={`${id}-p`}><Textarea required id={`${id}-p`} rows={2} disabled={locked} value={q.prompt} onChange={(e) => set({ prompt: e.target.value })} /></Fld>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_110px_130px]">
        <Fld label="Kind of answer" htmlFor={`${id}-k`}><Select id={`${id}-k`} disabled={locked} value={q.kind} onChange={(e) => set({ kind: e.target.value as Kind, correct: [] })}>{(Object.keys(KIND) as Kind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></Fld>
        {marked && <Fld label="Marks" htmlFor={`${id}-m`}><Input id={`${id}-m`} inputMode="decimal" disabled={locked} value={q.marks} onChange={(e) => set({ marks: e.target.value })} /></Fld>}
        {marked && q.kind !== "short" && !grid && <Fld label="Minus if wrong" htmlFor={`${id}-n`}><Input id={`${id}-n`} inputMode="decimal" disabled={locked} value={q.negative} onChange={(e) => set({ negative: e.target.value })} /></Fld>}
      </div>
      {q.image_url && <div className="flex items-start gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- a picture the teacher added, from private files */}
        <img src={q.image_url} alt={`Picture for question ${n}`} className="max-h-48 rounded-[8px]" />
        {!locked && <IconBtn icon="trash" label="Remove the picture" onClick={() => set({ image_url: "" })} />}</div>}

      {(CHOICE(q.kind) || grid) && (
        <Fld label={grid ? "Columns" : "Choices"} hint={!marked || grid ? "Paste a list to add several" : `Tick the correct ${q.kind === "multi" ? "choices" : "choice"}. Paste a list to add several`}>
          <div className="space-y-2">
            {q.options.map((o, k) => (
              <div key={k} className="flex items-center gap-3">
                {marked && !grid && <input type={q.kind === "multi" ? "checkbox" : "radio"} name={`correct-${q.key}`} disabled={locked} aria-label={`Choice ${k + 1} is correct`} title="Correct answer" checked={q.correct.includes(k)}
                  onChange={(e) => set({ correct: q.kind === "multi" ? (e.target.checked ? [...q.correct, k] : q.correct.filter((x) => x !== k)) : [k] })} />}
                <Input required={k < 2} className="min-w-0 flex-1" aria-label={`Question ${n} choice ${k + 1}`} disabled={locked} placeholder={`${grid ? "Column" : "Choice"} ${k + 1}`} value={o}
                  onChange={(e) => set({ options: q.options.map((x, j) => (j === k ? e.target.value : x)) })}
                  onKeyDown={(e) => { if (e.key === "Enter" && !locked) { e.preventDefault(); set({ options: [...q.options.slice(0, k + 1), "", ...q.options.slice(k + 1)], correct: q.correct.map((c) => (c > k ? c + 1 : c)), gcorrect: q.gcorrect.map((c) => (c != null && c > k ? c + 1 : c)) }); } }}
                  onPaste={(e) => { const t = e.clipboardData.getData("text"); if (t.includes("\n") && !locked) { e.preventDefault(); const lines = t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); set({ options: [...q.options.slice(0, k), ...lines, ...q.options.slice(k + 1)], correct: [], gcorrect: [] }); } }} />
                {!locked && q.options.length > 2 && <IconBtn icon="x" label={`Remove choice ${k + 1}`} onClick={() => set({ options: q.options.filter((_, j) => j !== k), correct: q.correct.filter((c) => c !== k).map((c) => (c > k ? c - 1 : c)),
                  gcorrect: q.gcorrect.map((c) => (c == null || c === k ? (undefined as unknown as number) : c > k ? c - 1 : c)) })} />}
              </div>))}
            {!locked && <Btn size={28} icon="new" onClick={() => set({ options: [...q.options, ""] })}>{grid ? "Add a column" : "Add a choice"}</Btn>}
          </div>
        </Fld>
      )}
      {grid && <>
        <Fld label="Rows" hint="One in each line" htmlFor={`${id}-r`}><Textarea id={`${id}-r`} rows={3} disabled={locked} value={q.rows} onChange={(e) => set({ rows: e.target.value, gcorrect: gridKeysForRows(q.rows, e.target.value, q.gcorrect) })} /></Fld>
        {marked && rows.length > 0 && <Fld label="Correct column of each row" hint="Marks are shared across the rows"><div className="overflow-x-auto"><table className="kc-table w-full"><thead><tr><th><span className="sr-only">Row</span></th>{q.options.map((o, c) => <th key={c} className="text-center">{o || `Column ${c + 1}`}</th>)}</tr></thead>
          <tbody>{rows.map((row, r) => (
            <tr key={r}><th scope="row" className="font-normal">{row}</th>{q.options.map((_, c) => <td key={c} className="text-center"><input type="radio" disabled={locked} name={`grid-${q.key}-${r}`} aria-label={`${row}: ${q.options[c] || `column ${c + 1}`}`} checked={q.gcorrect[r] === c}
              onChange={() => { const g = [...q.gcorrect]; g[r] = c; set({ gcorrect: g }); }} /></td>)}</tr>))}</tbody></table></div></Fld>}
      </>}
      {q.kind === "scale" && <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="From" htmlFor={`${id}-lo`}><Select id={`${id}-lo`} disabled={locked} value={q.smin} onChange={(e) => set({ smin: e.target.value })}>{["0", "1"].map((v) => <option key={v}>{v}</option>)}</Select></Fld>
        <Fld label="To" htmlFor={`${id}-hi`}><Select id={`${id}-hi`} disabled={locked} value={q.smax} onChange={(e) => set({ smax: e.target.value })}>{["2", "3", "4", "5", "6", "7", "8", "9", "10"].map((v) => <option key={v}>{v}</option>)}</Select></Fld>
        <Fld label="Words for the lowest" htmlFor={`${id}-ll`}><Input id={`${id}-ll`} disabled={locked} value={q.low} onChange={(e) => set({ low: e.target.value })} /></Fld>
        <Fld label="Words for the highest" htmlFor={`${id}-hl`}><Input id={`${id}-hl`} disabled={locked} value={q.high} onChange={(e) => set({ high: e.target.value })} /></Fld>
        {marked && <Fld label="Correct point" hint="Empty: an opinion, not marked" htmlFor={`${id}-sa`}><Input id={`${id}-sa`} inputMode="numeric" disabled={locked} value={q.sAns} onChange={(e) => set({ sAns: e.target.value })} /></Fld>}
      </div>}
      {marked && q.kind === "truefalse" && <Fld label="Correct answer"><Choices label={`Question ${n} correct answer`} disabled={locked} value={q.tf ? "true" : "false"} onChange={([v]) => set({ tf: v === "true" })} options={[{ value: "true", label: "True" }, { value: "false", label: "False" }]} /></Fld>}
      {marked && q.kind === "number" && <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="Answer" htmlFor={`${id}-a`}><Input required id={`${id}-a`} inputMode="decimal" disabled={locked} value={q.num} onChange={(e) => set({ num: e.target.value })} /></Fld>
        <Fld label="Give or take" htmlFor={`${id}-t`}><Input id={`${id}-t`} inputMode="decimal" disabled={locked} value={q.tol} onChange={(e) => set({ tol: e.target.value })} /></Fld></div>}
      {marked && q.kind === "text" && <Fld label="Accepted answers" hint="One in each line. Capitals and spaces do not matter" htmlFor={`${id}-ac`}><Textarea required id={`${id}-ac`} rows={2} disabled={locked} value={q.accepted} onChange={(e) => set({ accepted: e.target.value })} /></Fld>}
      {marked && hand[q.kind] && <p>{hand[q.kind]}</p>}
      {q.more && <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="Help under the question" htmlFor={`${id}-h`}><Input id={`${id}-h`} disabled={locked} value={q.hint} onChange={(e) => set({ hint: e.target.value })} /></Fld>
        <Fld label="Shown with the answer" htmlFor={`${id}-f`}><Input id={`${id}-f`} disabled={locked} value={q.feedback} onChange={(e) => set({ feedback: e.target.value })} /></Fld>
        {marked && <Fld label="Pool" hint="Questions of one pool are drawn at random" htmlFor={`${id}-po`}><Input id={`${id}-po`} disabled={locked} value={q.pool} onChange={(e) => set({ pool: e.target.value })} /></Fld>}
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox label="Must be answered" className="mr-auto" disabled={locked} checked={q.required} onChange={(e) => set({ required: e.target.checked })} />
        {!q.image_url && !locked && <label className="ct-btn ct-btn-28 cursor-pointer">{uploading ? "Uploading" : "Add a picture"}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" aria-label={`Picture for question ${n}`} onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file); e.target.value = ""; }} /></label>}
        {!locked && <Btn size={28} aria-pressed={q.section} onClick={() => set({ section: !q.section })}>{q.section ? "No new part here" : "Start a new part"}</Btn>}
        <Btn size={28} aria-expanded={q.more} onClick={() => set({ more: !q.more })}>{q.more ? "Less" : "More"}</Btn>
      </div>
    </section>
  );
}
