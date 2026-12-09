"use client";
import { logDownload } from "@/lib/access-log-client";
import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { when } from "@/lib/when";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { saveForm, publishForm, deleteForm, submitForm, type FKind, type FQuestion, type FormIn } from "@/app/dashboard/forms/actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const KIND: Record<FKind, string> = { single: "Multiple choice", multi: "Checkboxes", dropdown: "Dropdown", text: "Short answer", paragraph: "Paragraph", number: "Number", date: "Date", scale: "Linear scale", grid: "Multiple-choice grid" };
const STAFF_ROLES: [string, string][] = [["subject_teacher", "Subject teachers"], ["class_teacher", "Class teachers"], ["principal", "Principal"], ["office", "Office"], ["transport", "Transport"]];
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 16);
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null);
const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);

type QD = { key: number; kind: FKind; prompt: string; hint: string; options: string; rows: string; min: string; max: string; low: string; high: string; required: boolean; section: boolean; section_title: string; section_note: string };
let seq = 1;
const blank = (kind: FKind = "single"): QD => ({ key: seq++, kind, prompt: "", hint: "", options: "", rows: "", min: "1", max: "5", low: "", high: "", required: false, section: false, section_title: "", section_note: "" });
export type FormEdit = FormIn & { id: number; published: boolean; locked: boolean; questions: (FQuestion & { id: number })[] };

// The form builder: who it goes to, when, and the questions.
export function FormBuilder({ initial, sections, isAdmin, positions = [], years = [] }: { initial: FormEdit | null; sections: { id: number; label: string }[]; isAdmin: boolean;
  positions?: { id: number; name: string }[]; years?: { id: number; name: string; current: boolean }[] }) {
  const [f, setF] = useState({
    title: initial?.title ?? "", description: initial?.description ?? "", to_students: initial?.to_students ?? true, to_guardians: initial?.to_guardians ?? false, to_staff: initial?.to_staff ?? false,
    section_ids: initial?.section_ids ?? [] as number[], staff_roles: initial?.staff_roles ?? [] as string[], staff_titles: initial?.staff_titles ?? [] as number[],
    academic_year_id: initial?.academic_year_id ?? years.find((y) => y.current)?.id ?? null, anonymous: initial?.anonymous ?? false, editable: initial?.editable ?? true,
    opens: initial?.opens_at ? toLocal(initial.opens_at) : "", closes: initial?.closes_at ? toLocal(initial.closes_at) : "", done_message: initial?.done_message ?? "",
  });
  const [qs, setQs] = useState<QD[]>(initial?.questions?.length ? initial.questions.map((q) => ({ ...blank(q.kind), prompt: q.prompt, hint: q.hint ?? "", options: (q.options ?? []).join("\n"),
    rows: (q.config?.rows ?? []).join("\n"), min: String(q.config?.min ?? 1), max: String(q.config?.max ?? 5), low: q.config?.low ?? "", high: q.config?.high ?? "", required: q.required,
    section: !!(q.section_title || q.section_note), section_title: q.section_title ?? "", section_note: q.section_note ?? "" })) : [blank()]);
  const [secQ, setSecQ] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const locked = initial?.locked ?? false;
  const setQ = (k: number, p: Partial<QD>) => setQs((a) => a.map((q) => (q.key === k ? { ...q, ...p } : q)));
  const move = (i: number, d: number) => setQs((a) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return b; [b[i], b[j]] = [b[j], b[i]]; return b; });
  const save = () => start(async () => {
    const r = await saveForm(initial?.id ?? null, { title: f.title, description: f.description, to_students: f.to_students, to_guardians: f.to_guardians, to_staff: f.to_staff,
      section_ids: f.section_ids, staff_roles: f.staff_roles, staff_titles: f.to_staff ? f.staff_titles : [], academic_year_id: f.academic_year_id, anonymous: f.anonymous, editable: f.editable, opens_at: fromLocal(f.opens), closes_at: fromLocal(f.closes), done_message: f.done_message,
      questions: qs.map((q) => ({ kind: q.kind, prompt: q.prompt, hint: q.hint, required: q.required, section_title: q.section ? q.section_title : null, section_note: q.section ? q.section_note : null,
        options: ["single", "multi", "dropdown", "grid"].includes(q.kind) ? lines(q.options) : [],
        config: q.kind === "scale" ? { min: Number(q.min), max: Number(q.max), low: q.low, high: q.high } : q.kind === "grid" ? { rows: lines(q.rows) } : {} })) });
    setMsg(r.ok ? { ok: true, text: `${r.message ?? ""}${initial?.published ? "" : " Publish it when ready."}` } : { ok: false, text: r.error });
    if (r.ok && !initial) router.push(`/dashboard/forms?edit=${r.data}`); else if (r.ok) router.refresh();
  });
  const shownSecs = sections.filter((s) => f.section_ids.includes(s.id) || !secQ.trim() || s.label.toLowerCase().includes(secQ.trim().toLowerCase()));
  return (
    <div className="mx-auto max-w-3xl space-y-3 text-[13px]">
      <Card className="border-t-4 border-t-[#2a5ee0]"><CardBody className="space-y-2">
        <div><label className="block text-[12px] text-ink-700">Form title</label><Input required className="h-11 border-0 border-b border-hair px-0 text-[22px] font-semibold shadow-none focus:ring-0" aria-label="Form title" placeholder="Untitled form" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <Textarea className="border-0 border-b border-hair px-0 shadow-none focus:ring-0" rows={2} aria-label="Form description" placeholder="What it is for (optional)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </CardBody></Card>
      <Card><CardHeader title="Who fills it" /><CardBody className="space-y-2">
        <div className="flex flex-wrap gap-4">
          {([["to_students", "Students"], ["to_guardians", "Parents"], ...(isAdmin ? [["to_staff", "Staff"]] : [])] as ["to_students" | "to_guardians" | "to_staff", string][]).map(([k, l]) => (
            <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{l}</label>))}
        </div>
        {(f.to_students || f.to_guardians) && <div className="space-y-1">
          <p className="text-ink-700">{isAdmin ? "Students and parents of: (none ticked means everyone)" : "Of the sections:"}</p>
          <div className="flex flex-wrap items-center gap-2">{sections.length > 12 && <Input className="h-8 w-56" aria-label="Find a section" placeholder="Find a class or section" value={secQ} onChange={(e) => setSecQ(e.target.value)} />}
            <button type="button" className="text-[12px] text-[#2a5ee0] hover:underline" onClick={() => setF({ ...f, section_ids: [...new Set([...f.section_ids, ...shownSecs.map((x) => x.id)])] })}>tick all shown</button>
            <button type="button" className="text-[12px] text-ink-500 hover:underline" onClick={() => setF({ ...f, section_ids: [] })}>untick all</button></div>
          <div className="flex max-h-40 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">{shownSecs.map((s) => (
            <label key={s.id} className="flex items-center gap-1"><input type="checkbox" checked={f.section_ids.includes(s.id)} onChange={(e) => setF({ ...f, section_ids: e.target.checked ? [...f.section_ids, s.id] : f.section_ids.filter((x) => x !== s.id) })} />{s.label}</label>))}</div>
        </div>}
        {f.to_staff && <div className="flex flex-wrap gap-x-4 gap-y-1"><span className="text-ink-700">Staff (none ticked means all):</span>{STAFF_ROLES.map(([k, l]) => (
          <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={f.staff_roles.includes(k)} onChange={(e) => setF({ ...f, staff_roles: e.target.checked ? [...f.staff_roles, k] : f.staff_roles.filter((x) => x !== k) })} />{l}</label>))}</div>}
        {f.to_staff && positions.length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1"><span className="text-ink-700">Or holders of the positions:</span>{positions.map((p) => (
          <label key={p.id} className="flex items-center gap-1"><input type="checkbox" checked={f.staff_titles.includes(p.id)} onChange={(e) => setF({ ...f, staff_titles: e.target.checked ? [...f.staff_titles, p.id] : f.staff_titles.filter((x) => x !== p.id) })} />{p.name}</label>))}</div>}
        {f.to_staff && <p className="text-[12px] text-ink-500">Nothing ticked means all staff.</p>}
      </CardBody></Card>
      <Card><CardHeader title="Settings" /><CardBody className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <label className="flex items-center gap-1.5"><input type="checkbox" disabled={locked} checked={f.anonymous} onChange={(e) => setF({ ...f, anonymous: e.target.checked })} />Anonymous: answers are never shown with names</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.editable} onChange={(e) => setF({ ...f, editable: e.target.checked })} />People can change their answers until it closes</label>
        <label>Opens (optional)<Input type="datetime-local" className="mt-1" aria-label="Opens at" value={f.opens} onChange={(e) => setF({ ...f, opens: e.target.value })} /></label>
        <label>Closes (optional)<Input type="datetime-local" className="mt-1" aria-label="Closes at" value={f.closes} onChange={(e) => setF({ ...f, closes: e.target.value })} /></label>
        {years.length > 1 && <label>Academic year<Select className="mt-1" aria-label="Academic year" value={f.academic_year_id ?? ""} onChange={(e) => setF({ ...f, academic_year_id: Number(e.target.value) || null })}>
          {years.map((y) => <option key={y.id} value={y.id}>{y.name}{y.current ? " (current)" : ""}</option>)}</Select></label>}
        <label className="sm:col-span-2">Message after sending (optional)<Input className="mt-1" aria-label="Message after sending" value={f.done_message} onChange={(e) => setF({ ...f, done_message: e.target.value })} /></label>
      </CardBody></Card>
      {locked && <p className="rounded-sm border border-hair bg-panel px-3 py-2 text-ink-700">Questions are locked after the first answer. Recipients and dates can still change.</p>}
      {qs.map((q, i) => (
        <div key={q.key} className="space-y-2">
          {q.section && <Card className="border-l-4 border-l-[#2a5ee0]"><CardBody className="space-y-1">
            <Input className="h-9 text-[15px] font-semibold" aria-label={`Section title before question ${i + 1}`} disabled={locked} placeholder="Section title" value={q.section_title} onChange={(e) => setQ(q.key, { section_title: e.target.value })} />
            <Input className="h-8" aria-label={`Section description before question ${i + 1}`} disabled={locked} placeholder="Description (optional)" value={q.section_note} onChange={(e) => setQ(q.key, { section_note: e.target.value })} />
          </CardBody></Card>}
          <Card><CardBody className="space-y-2">
            <div className="flex flex-wrap items-start gap-2"><span className="mt-2 w-6 text-ink-500 tabular">{i + 1}.</span>
              <div className="min-w-[14rem] flex-1"><label className="block text-[12px] text-ink-700">Question</label><Textarea required className="w-full" rows={2} aria-label={`Question ${i + 1} text`} disabled={locked} placeholder="Question" value={q.prompt} onChange={(e) => setQ(q.key, { prompt: e.target.value })} /></div>
              <Select className="h-9 w-52" aria-label={`Question ${i + 1} kind`} disabled={locked} value={q.kind} onChange={(e) => setQ(q.key, { kind: e.target.value as FKind })}>{(Object.keys(KIND) as FKind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></div>
            <div className="ml-8 space-y-2">
              <Input className="h-8" aria-label={`Question ${i + 1} help text`} disabled={locked} placeholder="Help text (optional)" value={q.hint} onChange={(e) => setQ(q.key, { hint: e.target.value })} />
              {["single", "multi", "dropdown", "grid"].includes(q.kind) && <label className="block">{q.kind === "grid" ? "Columns" : "Choices"}, one per line<Textarea className="mt-1" rows={3} aria-label={`Question ${i + 1} choices`} disabled={locked} value={q.options} onChange={(e) => setQ(q.key, { options: e.target.value })} /></label>}
              {q.kind === "grid" && <label className="block">Rows, one per line<Textarea className="mt-1" rows={3} aria-label={`Question ${i + 1} rows`} disabled={locked} value={q.rows} onChange={(e) => setQ(q.key, { rows: e.target.value })} /></label>}
              {q.kind === "scale" && <div className="flex flex-wrap items-center gap-2">
                <Select className="h-8 w-16" aria-label={`Question ${i + 1} scale from`} disabled={locked} value={q.min} onChange={(e) => setQ(q.key, { min: e.target.value })}>{["0", "1"].map((v) => <option key={v}>{v}</option>)}</Select>to
                <Select className="h-8 w-16" aria-label={`Question ${i + 1} scale to`} disabled={locked} value={q.max} onChange={(e) => setQ(q.key, { max: e.target.value })}>{["2", "3", "4", "5", "6", "7", "8", "9", "10"].map((v) => <option key={v}>{v}</option>)}</Select>
                <Input className="h-8 w-36" aria-label={`Question ${i + 1} low label`} disabled={locked} placeholder="Label (optional)" value={q.low} onChange={(e) => setQ(q.key, { low: e.target.value })} />
                <Input className="h-8 w-36" aria-label={`Question ${i + 1} high label`} disabled={locked} placeholder="Label (optional)" value={q.high} onChange={(e) => setQ(q.key, { high: e.target.value })} /></div>}
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-hair pt-2 text-[12px]">
              <label className="flex items-center gap-1"><input type="checkbox" disabled={locked} checked={q.required} onChange={(e) => setQ(q.key, { required: e.target.checked })} />Required</label>
              {!locked && <span className="ml-auto flex flex-wrap gap-2">
                <button type="button" className="text-[#2a5ee0] hover:underline" onClick={() => setQ(q.key, { section: !q.section })}>{q.section ? "No section here" : "Start a section"}</button>
                <button type="button" aria-label={`Move question ${i + 1} up`} disabled={i === 0} className="px-1 disabled:text-ink-300" onClick={() => move(i, -1)}>↑</button>
                <button type="button" aria-label={`Move question ${i + 1} down`} disabled={i === qs.length - 1} className="px-1 disabled:text-ink-300" onClick={() => move(i, 1)}>↓</button>
                <button type="button" className="hover:underline" onClick={() => setQs((a) => [...a.slice(0, i + 1), { ...q, key: seq++, section: false }, ...a.slice(i + 1)])}>Duplicate</button>
                {qs.length > 1 && <button type="button" className="text-ink-500 hover:text-down" onClick={() => setQs((a) => a.filter((x) => x.key !== q.key))}>Delete</button>}</span>}
            </div>
          </CardBody></Card>
        </div>))}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-hair bg-white/95 py-2">
        {!locked && <Button size="sm" variant="ghost" onClick={() => setQs([...qs, blank(qs[qs.length - 1]?.kind)])}>Add a question</Button>}
        <Button disabled={pending} onClick={save}>Save the form</Button>
        {initial && <Button variant="subtle" disabled={pending} onClick={() => start(async () => { const r = await publishForm(initial.id, !initial.published); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); router.refresh(); })}>{initial.published ? "Hide" : "Publish"}</Button>}
        {initial && <Button variant="ghost" disabled={pending} onClick={() => { void navigator.clipboard?.writeText(`${location.origin}/dashboard/forms?fill=${initial.id}`); setMsg({ ok: true, text: "Link copied. Only the group can open it." }); }}>Copy the link</Button>}
        {initial && !locked && <Button variant="ghost" disabled={pending} onClick={() => { if (confirm("Delete this form?")) start(async () => { const r = await deleteForm(initial.id); if (r.ok) router.push("/dashboard/forms"); else setMsg({ ok: false, text: r.error }); }); }}>Delete</Button>}
        <Note m={msg} />
      </div>
    </div>
  );
}

type OpenQ = { id: number; kind: FKind; prompt: string; hint: string | null; options: string[]; config: { min?: number; max?: number; low?: string; high?: string; rows?: string[] }; required: boolean; section_title: string | null; section_note: string | null };
export type OpenForm = { id: number; title: string; description: string | null; anonymous: boolean; editable: boolean; open: boolean; not_yet?: boolean; preview?: boolean; opens_at?: string; done_message: string | null; mine: Record<string, unknown> | null; questions: OpenQ[];
  children?: { id: number; name: string; answered: boolean }[] | null; child?: number | null };

// Filling a form.
export function FormFill({ form }: { form: OpenForm }) {
  const [a, setA] = useState<Record<string, unknown>>(form.mine ?? {});
  const [raw, setRaw] = useState<Record<number, string>>(Object.fromEntries(form.questions.filter((q) => q.kind === "number" && form.mine?.[q.id] != null).map((q) => [q.id, String(form.mine![q.id])])));
  const [msg, setMsg] = useState<Msg>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const set = (id: number, v: unknown) => setA((x) => ({ ...x, [id]: v }));
  const empty = (q: OpenQ) => { const v = a[q.id]; return v == null || v === "" || (Array.isArray(v) && (v.length === 0 || (q.kind === "grid" && v.some((x) => x == null)))); };
  const kids = form.children ?? [];
  const kid = kids.find((k) => k.id === form.child) ?? null;
  const next = kids.find((k) => k.id !== form.child && !k.answered);
  if (done) return <Card><CardBody className="space-y-2 text-[14px]"><p className="font-semibold text-ink-900">Sent{kid ? ` for ${kid.name}` : ""}.</p>{form.done_message && <p className="text-ink-700">{form.done_message}</p>}
    {next && <Link href={`/dashboard/forms?fill=${form.id}&child=${next.id}`} className="block font-medium text-[#2a5ee0] underline">Now fill it for {next.name}</Link>}
    <Link href="/dashboard/forms" className="text-[#2a5ee0] underline">Back to forms</Link></CardBody></Card>;
  const readOnly = !form.open || !!form.preview || (!!form.mine && !form.editable);
  return (
    <div className="space-y-3 text-[14px]">
      <Card className="border-t-4 border-t-[#2a5ee0]"><CardBody className="space-y-1"><p className="text-[20px] font-semibold text-ink-900">{form.title}</p>{form.description && <p className="whitespace-pre-line text-ink-700">{form.description}</p>}
        <p className="text-[12px] text-ink-500">{form.anonymous ? "Anonymous: your name is not shown with your answers." : "Your name is shown with your answers."}{form.mine ? (form.editable && form.open ? " You have answered; you can change your answers." : " You have answered.") : ""}{form.preview ? " Preview: this is how the form looks to the group." : form.not_yet ? ` Opens ${form.opens_at ? when(form.opens_at) : "later"}.` : !form.open ? " This form is closed." : ""}</p>
        {kids.length > 1 && <div className="flex flex-wrap items-center gap-1.5 text-[13px]"><span className="text-ink-700">Answering for:</span>{kids.map((k) => (
          <Link key={k.id} href={`/dashboard/forms?fill=${form.id}&child=${k.id}`} className={`rounded-sm border px-2 py-0.5 ${k.id === form.child ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{k.name}{k.answered ? " (answered)" : ""}</Link>))}</div>}
        {kids.length === 1 && kid && <p className="text-[13px] text-ink-700">Answering for {kid.name}.</p>}
        <p className="text-[12px] text-down">* Required</p></CardBody></Card>
      {form.questions.map((q, i) => (
        <div key={q.id} className="space-y-2">
          {q.section_title && <div className="rounded-sm border-l-4 border-[#2a5ee0] bg-[#f4f5f5] px-3 py-2"><p className="font-semibold">{q.section_title}</p>{q.section_note && <p className="text-[13px] text-ink-700">{q.section_note}</p>}</div>}
          <Card><CardBody className="space-y-2">
            <p className="font-medium text-ink-900">{q.prompt}{q.required && <span className="text-down"> *</span>}</p>
            {q.hint && <p className="text-[12px] text-ink-500">{q.hint}</p>}
            <fieldset disabled={readOnly} className="space-y-1">
              {q.kind === "single" && q.options.map((o, k) => <label key={k} className="flex items-center gap-2"><input type="radio" name={`f${q.id}`} checked={a[q.id] === k} onChange={() => set(q.id, k)} />{o}</label>)}
              {q.kind === "multi" && q.options.map((o, k) => { const cur = (a[q.id] as number[] | undefined) ?? []; return <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={cur.includes(k)} onChange={(e) => set(q.id, e.target.checked ? [...cur, k] : cur.filter((x) => x !== k))} />{o}</label>; })}
              {q.kind === "dropdown" && <Select className="w-72" aria-label={`Answer ${i + 1}`} value={a[q.id] == null ? "" : String(a[q.id])} onChange={(e) => set(q.id, e.target.value === "" ? null : Number(e.target.value))}><option value="">Choose</option>{q.options.map((o, k) => <option key={k} value={k}>{o}</option>)}</Select>}
              {q.kind === "text" && <Input className="max-w-md" maxLength={300} aria-label={`Answer ${i + 1}`} value={(a[q.id] as string) ?? ""} onChange={(e) => set(q.id, e.target.value)} />}
              {q.kind === "paragraph" && <Textarea rows={4} maxLength={5000} aria-label={`Answer ${i + 1}`} value={(a[q.id] as string) ?? ""} onChange={(e) => set(q.id, e.target.value)} />}
              {q.kind === "number" && <Input className="w-40" inputMode="decimal" aria-label={`Answer ${i + 1}`} value={raw[q.id] ?? ""} onChange={(e) => { const v = e.target.value; setRaw((x) => ({ ...x, [q.id]: v })); const t = v.trim(); set(q.id, t === "" || !Number.isFinite(Number(t)) ? null : Number(t)); }} />}
              {q.kind === "date" && <Input type="date" className="w-48" aria-label={`Answer ${i + 1}`} value={(a[q.id] as string) ?? ""} onChange={(e) => set(q.id, e.target.value || null)} />}
              {q.kind === "scale" && <div className="flex flex-wrap items-end gap-3">{q.config.low && <span className="text-[12px] text-ink-500">{q.config.low}</span>}
                {Array.from({ length: (q.config.max ?? 5) - (q.config.min ?? 1) + 1 }, (_, k) => (q.config.min ?? 1) + k).map((v) => (
                  <label key={v} className="flex flex-col items-center text-[12px]"><span className="tabular">{v}</span><input type="radio" name={`f${q.id}`} aria-label={`${v}`} checked={a[q.id] === v} onChange={() => set(q.id, v)} /></label>))}
                {q.config.high && <span className="text-[12px] text-ink-500">{q.config.high}</span>}</div>}
              {q.kind === "grid" && <div className="overflow-x-auto"><table className="text-[13px]"><thead><tr><th />{q.options.map((o, c) => <th key={c} className="px-2 text-[12px] font-normal text-ink-700">{o}</th>)}</tr></thead>
                <tbody>{(q.config.rows ?? []).map((row, r) => { const cur = (a[q.id] as (number | null)[] | undefined) ?? (q.config.rows ?? []).map(() => null); return (
                  <tr key={r} className="border-t border-hair"><td className="py-1 pr-3">{row}</td>{q.options.map((o, c) => <td key={c} className="px-2 text-center"><input type="radio" name={`f${q.id}-${r}`} aria-label={`${row}: ${o}`} checked={cur[r] === c} onChange={() => { const n = [...cur]; n[r] = c; set(q.id, n); }} /></td>)}</tr>); })}</tbody></table></div>}
            </fieldset>
          </CardBody></Card>
        </div>))}
      <Note m={msg} />
      {!readOnly && <Button disabled={pending} onClick={() => {
        const miss = form.questions.filter((q) => q.required && empty(q));
        if (miss.length) { setMsg({ ok: false, text: `Answer the required question${miss.length === 1 ? "" : "s"} (marked *): ${miss.map((q) => form.questions.indexOf(q) + 1).join(", ")}.` }); return; }
        start(async () => { const r = await submitForm(form.id, a, form.child ?? null); if (r.ok) setDone(true); else setMsg({ ok: false, text: r.error }); });
      }}>{form.mine ? "Send the changes" : "Send"}</Button>}
    </div>
  );
}

type ResQ = { id: number; kind: FKind; prompt: string; options: string[]; config: OpenQ["config"]; answered: number; counts: (number | number[])[] | null; average: number | null; texts: string[] | null };
type Row = { name: string; role: string; section: string | null; child?: string | null; at: string; answers: Record<string, unknown>; total?: number };
export type FormResultsData = { responses: number; hidden?: boolean; by_role: Record<string, number>; questions: ResQ[]; rows: Row[] };
const fetchRows = async (id: number, offset: number, limit: number) => {
  const { data } = await createClient().rpc("form_rows" as never, { p_id: id, p_offset: offset, p_limit: limit } as never);
  return (data ?? []) as unknown as Row[];
};

// The summary of answers, and (when not anonymous) each person's answers.
export function FormResults({ formId, title, data, anonymous }: { formId: number; title: string; data: FormResultsData; anonymous: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!anonymous) void fetchRows(formId, 0, 100).then(setRows); }, [formId, anonymous]);
  const total = rows[0]?.total ?? rows.length;
  const show = (q: ResQ, v: unknown) => v == null ? "" : q.kind === "single" || q.kind === "dropdown" ? q.options[Number(v)] ?? "" : q.kind === "multi" ? (v as number[]).map((k) => q.options[k]).join("; ")
    : q.kind === "grid" ? (v as (number | null)[]).map((c, r) => `${q.config.rows?.[r]}: ${c == null ? "-" : q.options[c]}`).join("; ") : String(v);
  const csv = async () => {
    setBusy(true);
    const all: Row[] = [];
    for (let off = 0; off < 20000; off += 1000) { const page = await fetchRows(formId, off, 1000); all.push(...page); if (page.length < 1000) break; }
    setBusy(false);
    const esc = (v: unknown) => { let x = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const head = [...(anonymous ? [] : ["Name", "Role", "Child", "Section"]), "Answered at", ...data.questions.map((q) => q.prompt)];
    const body = all.map((r) => [...(anonymous ? [] : [r.name, r.role, r.child ?? "", r.section ?? ""]), when(r.at), ...data.questions.map((q) => show(q, r.answers[q.id]))].map(esc).join(","));
    const blob = new Blob(["﻿" + [head.map(esc).join(","), ...body].join("\n")], { type: "text/csv;charset=utf-8" });
    const el = document.createElement("a"); el.href = URL.createObjectURL(blob); el.download = `${title.replace(/[^\w\- ]+/g, "").trim() || "form"}.csv`; el.click(); URL.revokeObjectURL(el.href);
    logDownload("Form answers", el.download, { rows: all.length });
  };
  const bar = (n: number, of: number) => (<span className="flex items-center gap-2"><span className="h-3 flex-1 rounded-sm bg-panel"><span className="block h-3 rounded-sm bg-[#c8102e]" style={{ width: `${of ? (100 * n) / of : 0}%` }} /></span><span className="w-16 text-right tabular text-ink-700">{n} ({of ? Math.round((100 * n) / of) : 0}%)</span></span>);
  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-4"><p className="text-[20px] font-semibold tabular">{data.responses} <span className="text-[13px] font-normal text-ink-500">responses</span></p>
        <span className="text-ink-500">{Object.entries(data.by_role).map(([k, n]) => `${n} ${k === "guardian" ? "parents" : k === "staff" ? "staff" : "students"}`).join(", ")}</span>
        {!anonymous && <span className="ml-auto"><Button size="sm" variant="ghost" disabled={!data.responses || busy} onClick={() => void csv()}>{busy ? "Preparing…" : "Download as a spreadsheet"}</Button></span>}</div>
      {anonymous && <p className="text-ink-500">Anonymous: answers are shown only together, never with names{data.hidden ? "" : ", and written answers in a shuffled order"}.</p>}
      {data.hidden && <p className="text-ink-700">Anonymous summaries show from 5 responses.</p>}
      {data.questions.map((q, i) => (
        <Card key={q.id}><CardBody className="space-y-2">
          <p className="font-medium text-ink-900">{i + 1}. {q.prompt}</p>
          <p className="text-[12px] text-ink-500">{q.answered} answered{q.average != null ? ` average ${q.average}` : ""}</p>
          {q.counts && ["single", "multi", "dropdown"].includes(q.kind) && <div className="space-y-1">{q.options.map((o, k) => <div key={k} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-2"><span>{o}</span>{bar(Number(q.counts![k] ?? 0), q.answered)}</div>)}</div>}
          {q.counts && q.kind === "scale" && <div className="space-y-1">{(q.counts as number[]).map((n, k) => <div key={k} className="grid grid-cols-[minmax(0,14rem)_1fr] items-center gap-2"><span>{(q.config.min ?? 1) + k}</span>{bar(n, q.answered)}</div>)}</div>}
          {q.counts && q.kind === "grid" && <div className="overflow-x-auto"><table className="text-[12px]"><thead><tr><th />{q.options.map((o, c) => <th key={c} className="px-2 font-normal text-ink-700">{o}</th>)}</tr></thead>
            <tbody>{(q.counts as number[][]).map((row, r) => <tr key={r} className="border-t border-hair"><td className="py-1 pr-3">{q.config.rows?.[r]}</td>{row.map((n, c) => <td key={c} className="px-2 text-center tabular">{n}</td>)}</tr>)}</tbody></table></div>}
          {q.texts && q.texts.length > 0 && <ul className="max-h-60 space-y-1 overflow-y-auto">{q.texts.map((t, k) => <li key={k} className="rounded-sm bg-panel px-2 py-1">{t}</li>)}</ul>}
        </CardBody></Card>))}
      {!anonymous && rows.length > 0 && <Card><CardHeader title={`Each response (${total})`} /><CardBody className="overflow-x-auto p-0">
        <table className="w-full text-[12px]"><thead><tr className="text-left text-ink-500"><th className="px-3 py-2 font-normal">Name</th><th className="px-2 font-normal">When</th>{data.questions.map((q, i) => <th key={q.id} className="px-2 font-normal">{i + 1}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => (
            <tr key={k} className="border-t border-hair"><td className="px-3 py-1.5"><b>{r.name}</b><span className="block text-ink-500">{r.role === "guardian" ? `parent${r.child ? ` of ${r.child}` : ""}` : r.role}{r.section ? ` ${r.section}` : ""}</span></td>
              <td className="px-2 text-ink-500">{when(r.at)}</td>
              {data.questions.map((q) => <td key={q.id} className="px-2">{show(q, r.answers[q.id])}</td>)}</tr>))}</tbody></table>
        {rows.length < total && <div className="p-2"><Button size="sm" variant="ghost" disabled={busy} onClick={() => { setBusy(true); void fetchRows(formId, rows.length, 200).then((more) => { setRows((x) => [...x, ...more]); setBusy(false); }); }}>Show more</Button></div>}
      </CardBody></Card>}
    </div>
  );
}
