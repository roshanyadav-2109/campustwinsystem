"use client";
// Making a form: its title and who fills it, then the questions. The settings stand beside them, each with what it is now, and open at the side.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveForm, publishForm, deleteForm, type FKind, type FQuestion, type FormIn } from "@/app/dashboard/forms/actions";
import { Btn, Fld, IconBtn, Input, Note, PageHead, Select, Textarea } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, Icon, SidePanel } from "@/ui/kit";

const KIND: Record<FKind, string> = { single: "One choice", multi: "Several choices", dropdown: "One from a list", text: "Short answer", paragraph: "Long answer", number: "Number", date: "Date", scale: "Scale", grid: "Grid, one choice in each row" };
const STAFF_ROLES: [string, string][] = [["subject_teacher", "Subject teachers"], ["class_teacher", "Class teachers"], ["principal", "Principal"], ["office", "Office"], ["transport", "Transport"]];
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null);
const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);
const CHOICE = ["single", "multi", "dropdown", "grid"];

type QD = { key: number; kind: FKind; prompt: string; hint: string; options: string; rows: string; min: string; max: string; low: string; high: string; required: boolean; section: boolean; section_title: string; section_note: string };
let seq = 1;
const blank = (kind: FKind = "single"): QD => ({ key: seq++, kind, prompt: "", hint: "", options: "", rows: "", min: "1", max: "5", low: "", high: "", required: false, section: false, section_title: "", section_note: "" });
export type FormEdit = FormIn & { id: number; published: boolean; locked: boolean; questions: (FQuestion & { id: number })[] };

export function FormBuilder({ initial, sections, isAdmin, positions = [], years = [] }: { initial: FormEdit | null; sections: { id: number; label: string }[]; isAdmin: boolean;
  positions?: { id: number; name: string }[]; years?: { id: number; name: string; current: boolean }[] }) {
  const [f, setF] = useState({
    title: initial?.title ?? "", description: initial?.description ?? "", to_students: initial?.to_students ?? true, to_guardians: initial?.to_guardians ?? false, to_staff: initial?.to_staff ?? false,
    section_ids: initial?.section_ids ?? [] as number[], staff_roles: initial?.staff_roles ?? [] as string[], staff_titles: initial?.staff_titles ?? [] as number[],
    academic_year_id: initial?.academic_year_id ?? years.find((y) => y.current)?.id ?? null, anonymous: initial?.anonymous ?? false, editable: initial?.editable ?? true,
    opens: initial?.opens_at ? toLocal(initial.opens_at) : "", closes: initial?.closes_at ? toLocal(initial.closes_at) : "", done_message: initial?.done_message ?? "",
  });
  const [qs, setQs] = useState<QD[]>(() => (initial?.questions?.length ? initial.questions.map((q) => ({ ...blank(q.kind), prompt: q.prompt, hint: q.hint ?? "", options: (q.options ?? []).join("\n"),
    rows: (q.config?.rows ?? []).join("\n"), min: String(q.config?.min ?? 1), max: String(q.config?.max ?? 5), low: q.config?.low ?? "", high: q.config?.high ?? "", required: q.required,
    section: !!(q.section_title || q.section_note), section_title: q.section_title ?? "", section_note: q.section_note ?? "" })) : [blank()]));
  const [secQ, setSecQ] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [panel, setPanel] = useState<"who" | "when" | "answers" | null>(null);
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const locked = initial?.locked ?? false;
  const setQ = (k: number, p: Partial<QD>) => setQs((a) => a.map((q) => (q.key === k ? { ...q, ...p } : q)));
  const move = (i: number, d: number) => setQs((a) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return b; [b[i], b[j]] = [b[j], b[i]]; return b; });
  const save = () => start(async () => {
    const r = await saveForm(initial?.id ?? null, { title: f.title, description: f.description, to_students: f.to_students, to_guardians: f.to_guardians, to_staff: f.to_staff,
      section_ids: f.section_ids, staff_roles: f.staff_roles, staff_titles: f.to_staff ? f.staff_titles : [], academic_year_id: f.academic_year_id, anonymous: f.anonymous, editable: f.editable, opens_at: fromLocal(f.opens), closes_at: fromLocal(f.closes), done_message: f.done_message,
      questions: qs.map((q) => ({ kind: q.kind, prompt: q.prompt, hint: q.hint, required: q.required, section_title: q.section ? q.section_title : null, section_note: q.section ? q.section_note : null,
        options: CHOICE.includes(q.kind) ? lines(q.options) : [],
        config: q.kind === "scale" ? { min: Number(q.min), max: Number(q.max), low: q.low, high: q.high } : q.kind === "grid" ? { rows: lines(q.rows) } : {} })) });
    setMsg(r.ok ? { ok: true, text: `${r.message ?? ""}${initial?.published ? "" : " Publish it when ready."}` } : { ok: false, text: r.error });
    if (r.ok && !initial) router.push(`/dashboard/forms?edit=${r.data}`); else if (r.ok) router.refresh();
  });
  const shownSecs = sections.filter((s) => f.section_ids.includes(s.id) || !secQ.trim() || s.label.toLowerCase().includes(secQ.trim().toLowerCase()));
  const people = [f.to_students && "Students", f.to_guardians && "Parents", f.to_staff && "Staff"].filter(Boolean).join(", ");
  const part = [(f.to_students || f.to_guardians) && f.section_ids.length > 0 && `${f.section_ids.length} ${f.section_ids.length === 1 ? "section" : "sections"}`, f.to_staff && (f.staff_roles.length + f.staff_titles.length > 0) && "chosen staff"].filter(Boolean).join(", ");
  const day = (v: string) => (v ? new Date(`${v}:00+05:30`).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");
  const settings: { key: "who" | "when" | "answers"; title: string; now: string }[] = [
    { key: "who", title: "Who fills it", now: people ? (part ? `${people}: ${part}` : people) : "Nobody yet" },
    { key: "when", title: "When", now: [f.opens && `Opens ${day(f.opens)}`, f.closes && `Closes ${day(f.closes)}`].filter(Boolean).join(", ") || "Open once published, no end" },
    { key: "answers", title: "Answers", now: `${f.anonymous ? "Without names" : "With names"}, ${f.editable ? "can be changed" : "sent once"}` },
  ];
  return (
    <div>
      <PageHead title={initial ? "Edit form" : "New form or survey"} back={{ href: "/dashboard/forms", label: "Forms" }}>
        {initial && !locked && <Btn kind="quiet" disabled={pending} onClick={() => setAsking(true)}>Delete</Btn>}
        {initial && <Btn disabled={pending} onClick={() => { void navigator.clipboard?.writeText(`${location.origin}/dashboard/forms?fill=${initial.id}`); setMsg({ ok: true, text: "Link copied. Only the group can open it." }); }}>Copy the link</Btn>}
        {initial && <Btn disabled={pending} onClick={() => start(async () => { const r = await publishForm(initial.id, !initial.published); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>{initial.published ? "Hide" : "Publish"}</Btn>}
        <Btn kind="primary" disabled={pending} onClick={save}>{pending ? "Saving" : "Save the form"}</Btn>
      </PageHead>
      {msg && <div className="mb-4"><Note ok={msg.ok}>{msg.text}</Note></div>}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <section className="space-y-5 rounded-[8px] bg-panel p-5">
            <Fld label="Form title" htmlFor="fb-t"><Input required id="fb-t" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Fld>
            <Fld label="What it is for" htmlFor="fb-d"><Textarea id="fb-d" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Fld>
          </section>
          <h2 className="ct-h2 pt-4">{qs.length} question{qs.length === 1 ? "" : "s"}</h2>
          {locked && <Note ok={false}>Questions are locked after the first answer. Recipients and dates can still change.</Note>}
          {qs.map((q, i) => (
            <Question key={q.key} q={q} i={i} last={i === qs.length - 1} only={qs.length === 1} locked={locked} set={(p) => setQ(q.key, p)} move={(d) => move(i, d)}
              duplicate={() => setQs((a) => [...a.slice(0, i + 1), { ...q, key: seq++, section: false }, ...a.slice(i + 1)])} remove={() => setQs((a) => a.filter((x) => x.key !== q.key))} />
          ))}
          {!locked && <Btn icon="new" onClick={() => setQs([...qs, blank(qs[qs.length - 1]?.kind)])}>Add a question</Btn>}
        </div>
        <aside aria-label="Settings" className="rounded-[8px] bg-panel p-3 lg:sticky lg:top-4">
          <h2 className="px-2 pb-2 pt-1 text-[16px] font-semibold">Settings</h2>
          <ul className="space-y-2">{settings.map((x) => (
            <li key={x.key}><button type="button" className="flex min-h-[46px] w-full items-center gap-3 rounded-[8px] bg-white px-4 py-2.5 text-left hover:bg-[var(--k-onh)]" onClick={() => setPanel(x.key)}>
              <span className="min-w-0 flex-1"><b className="block font-semibold">{x.title}</b><span className="block break-words">{x.now}</span></span><Icon name="caret-right" size={14} /></button></li>
          ))}</ul>
        </aside>
      </div>

      <SidePanel open={panel === "who"} onClose={() => setPanel(null)} title="Who fills it">
        <div className="space-y-6">
          <Choices many label="Who fills it" value={[f.to_students && "to_students", f.to_guardians && "to_guardians", f.to_staff && "to_staff"].filter(Boolean) as string[]}
            onChange={(v) => setF({ ...f, to_students: v.includes("to_students"), to_guardians: v.includes("to_guardians"), to_staff: v.includes("to_staff") })}
            options={[{ value: "to_students", label: "Students" }, { value: "to_guardians", label: "Parents" }, ...(isAdmin ? [{ value: "to_staff", label: "Staff" }] : [])]} />
          {(f.to_students || f.to_guardians) && <Fld label={isAdmin ? "Sections" : "Of the sections"} hint={isAdmin ? "None ticked: everyone" : undefined}>
            {sections.length > 12 && <Input type="search" className="mb-2" aria-label="Find a section" placeholder="Class or section" value={secQ} onChange={(e) => setSecQ(e.target.value)} />}
            <div className="mb-2 flex gap-2"><Btn size={28} onClick={() => setF({ ...f, section_ids: [...new Set([...f.section_ids, ...shownSecs.map((x) => x.id)])] })}>{secQ.trim() ? "Choose all shown" : "Choose all"}</Btn><Btn size={28} disabled={!f.section_ids.length} onClick={() => setF({ ...f, section_ids: [] })}>None</Btn></div>
            <div className="max-h-72 overflow-y-auto"><Choices many label="Sections" value={f.section_ids.map(String)} onChange={(v) => setF({ ...f, section_ids: v.map(Number) })} options={shownSecs.map((s) => ({ value: String(s.id), label: s.label }))} /></div>
          </Fld>}
          {f.to_staff && <Fld label="Staff" hint={positions.length ? undefined : "None ticked: all staff"}><Choices many label="Staff" value={f.staff_roles} onChange={(v) => setF({ ...f, staff_roles: v })} options={STAFF_ROLES.map(([value, label]) => ({ value, label }))} /></Fld>}
          {f.to_staff && positions.length > 0 && <Fld label="Or those who hold these posts" hint="Nothing ticked in both: all staff"><Choices many label="Posts" value={f.staff_titles.map(String)} onChange={(v) => setF({ ...f, staff_titles: v.map(Number) })} options={positions.map((p) => ({ value: String(p.id), label: p.name }))} /></Fld>}
        </div>
      </SidePanel>
      <SidePanel open={panel === "when"} onClose={() => setPanel(null)} title="When">
        <div className="space-y-5">
          <Fld label="Opens" hint="Empty: once published" htmlFor="fb-o"><Input id="fb-o" type="datetime-local" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></Fld>
          <Fld label="Closes" hint="Empty: stays open" htmlFor="fb-c"><Input id="fb-c" type="datetime-local" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></Fld>
          {years.length > 1 && <Fld label="Academic year" htmlFor="fb-y"><Select id="fb-y" value={f.academic_year_id ?? ""} onChange={(e) => setF({ ...f, academic_year_id: Number(e.target.value) || null })}>{years.map((y) => <option key={y.id} value={y.id}>{y.name}{y.current ? " (current)" : ""}</option>)}</Select></Fld>}
        </div>
      </SidePanel>
      <SidePanel open={panel === "answers"} onClose={() => setPanel(null)} title="Answers">
        <div className="space-y-5">
          <Checkbox label="Anonymous" help="Answers are never shown with names" disabled={locked} checked={f.anonymous} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} />
          <Checkbox label="People can change their answers" help="Until the form closes" checked={f.editable} onChange={(e) => setF({ ...f, editable: e.target.checked })} />
          <Fld label="Message after sending" htmlFor="fb-m"><Input id="fb-m" value={f.done_message} onChange={(e) => setF({ ...f, done_message: e.target.value })} /></Fld>
        </div>
      </SidePanel>
      {initial && <ConfirmDialog open={asking} onClose={() => setAsking(false)} title="Delete this form?" confirm="Delete" busy={pending} error={msg && !msg.ok ? msg.text : null}
        onConfirm={() => start(async () => { const r = await deleteForm(initial.id); if (r.ok) router.push("/dashboard/forms"); else setMsg({ ok: false, text: r.error }); })} />}
    </div>
  );
}

function Question({ q, i, last, only, locked, set, move, duplicate, remove }: { q: QD; i: number; last: boolean; only: boolean; locked: boolean; set: (p: Partial<QD>) => void; move: (d: number) => void; duplicate: () => void; remove: () => void }) {
  const n = i + 1, id = `f${q.key}`, grid = q.kind === "grid";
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="Kind of answer" htmlFor={`${id}-k`}><Select id={`${id}-k`} disabled={locked} value={q.kind} onChange={(e) => set({ kind: e.target.value as FKind })}>{(Object.keys(KIND) as FKind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></Fld>
        <Fld label="Help under the question" htmlFor={`${id}-h`}><Input id={`${id}-h`} disabled={locked} value={q.hint} onChange={(e) => set({ hint: e.target.value })} /></Fld>
      </div>
      {CHOICE.includes(q.kind) && <div className="grid gap-4 sm:grid-cols-2">
        {grid && <Fld label="Rows" hint="One on each line" htmlFor={`${id}-r`}><Textarea required id={`${id}-r`} rows={4} disabled={locked} value={q.rows} onChange={(e) => set({ rows: e.target.value })} /></Fld>}
        <Fld label={grid ? "Columns" : "Choices"} hint="One on each line" className={grid ? "" : "sm:col-span-2"} htmlFor={`${id}-o`}><Textarea required id={`${id}-o`} rows={4} disabled={locked} value={q.options} onChange={(e) => set({ options: e.target.value })} /></Fld>
      </div>}
      {q.kind === "scale" && <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="From" htmlFor={`${id}-lo`}><Select id={`${id}-lo`} disabled={locked} value={q.min} onChange={(e) => set({ min: e.target.value })}>{["0", "1"].map((v) => <option key={v}>{v}</option>)}</Select></Fld>
        <Fld label="To" htmlFor={`${id}-hi`}><Select id={`${id}-hi`} disabled={locked} value={q.max} onChange={(e) => set({ max: e.target.value })}>{["2", "3", "4", "5", "6", "7", "8", "9", "10"].map((v) => <option key={v}>{v}</option>)}</Select></Fld>
        <Fld label="Words for the lowest" htmlFor={`${id}-ll`}><Input id={`${id}-ll`} disabled={locked} value={q.low} onChange={(e) => set({ low: e.target.value })} /></Fld>
        <Fld label="Words for the highest" htmlFor={`${id}-hl`}><Input id={`${id}-hl`} disabled={locked} value={q.high} onChange={(e) => set({ high: e.target.value })} /></Fld>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox label="Must be answered" className="mr-auto" disabled={locked} checked={q.required} onChange={(e) => set({ required: e.target.checked })} />
        {!locked && <Btn size={28} aria-pressed={q.section} onClick={() => set({ section: !q.section })}>{q.section ? "No new part here" : "Start a new part"}</Btn>}
      </div>
    </section>
  );
}
