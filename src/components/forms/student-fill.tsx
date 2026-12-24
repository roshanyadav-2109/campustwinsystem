"use client";
// A student or parent fills one form or survey: one column of questions as wide as reading needs, Send always in view.
// What may be answered, and when, is the same as in forms.tsx (FormFill), which staff keep.
import { useRef, useState, useTransition } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Btn, Choice, Note, PageHead } from "@/ui/parts";
import { Checkbox, Choices, Icon, Radio, Sign, StateButton } from "@/ui/kit";
import { FactBlocks } from "@/components/student/records";
import { when } from "@/lib/when";
import { submitForm } from "@/app/dashboard/forms/actions";
import type { OpenForm } from "./forms";

type Q = OpenForm["questions"][number];

export function StudentFill({ form }: { form: OpenForm }) {
  const [a, setA] = useState<Record<string, unknown>>(form.mine ?? {});
  const [raw, setRaw] = useState<Record<number, string>>(Object.fromEntries(form.questions.filter((q) => q.kind === "number" && form.mine?.[q.id] != null).map((q) => [q.id, String(form.mine![q.id])])));
  const [miss, setMiss] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const empty = (q: Q) => { const v = a[q.id]; return v == null || v === "" || (Array.isArray(v) && (v.length === 0 || (q.kind === "grid" && v.some((x) => x == null)))); };
  const set = (id: number, v: unknown) => { setA((x) => ({ ...x, [id]: v })); setMiss((m) => { if (!m.has(id)) return m; const n = new Set(m); n.delete(id); return n; }); };
  const kids = form.children ?? [];
  const kid = kids.find((k) => k.id === form.child) ?? null;
  const next = kids.find((k) => k.id !== form.child && !k.answered);
  const back = { href: "/dashboard/forms", label: "Forms" };

  if (done) {
    return (
      <div>
        <PageHead title={form.title} back={back} />
        <div className="w-fit max-w-[720px] space-y-4 rounded-[8px] bg-panel px-5 py-4 text-[14px] text-ink-900">
          <p role="status" className="kc-fine font-semibold"><Sign kind="ok" size={18} />Your answers are sent{kid ? ` for ${kid.name}` : ""}</p>
          {form.done_message && <p className="whitespace-pre-line">{form.done_message}</p>}
          <div className="flex flex-wrap gap-2">
            {next && <Btn kind="primary" href={`/dashboard/forms?fill=${form.id}&child=${next.id}`}>Fill it for {next.name}</Btn>}
            <Btn kind={next ? "quiet" : "secondary"} className={next ? "" : "bg-white!"} href="/dashboard/forms">All forms</Btn>
          </div>
        </div>
      </div>
    );
  }
  const readOnly = !form.open || !!form.preview || (!!form.mine && !form.editable);
  const state = form.preview ? "Preview" : form.not_yet ? `Opens ${form.opens_at ? when(form.opens_at) : "later"}` : !form.open ? "Closed" : form.mine ? (form.editable ? "Answered, you can change it" : "Answered") : null;
  const send = () => {
    const m = form.questions.filter((q) => q.required && empty(q));
    if (m.length) {
      setMiss(new Set(m.map((q) => q.id)));
      setError(`${m.length} ${m.length === 1 ? "question needs" : "questions need"} an answer.`);
      box.current?.querySelector(`[data-q="${m[0].id}"]`)?.scrollIntoView({ block: "center" });
      return;
    }
    setError(null);
    start(async () => { const r = await submitForm(form.id, a, form.child ?? null); if (r.ok) setDone(true); else setError(r.error); });
  };
  return (
    <div ref={box}>
      <PageHead title={form.title} back={back} />
      {kids.length > 1 && <Choice label="Answering for" items={kids.map((k) => ({ href: `/dashboard/forms?fill=${form.id}&child=${k.id}`, label: k.answered ? `${k.name}, answered` : k.name, active: k.id === form.child }))} />}
      <FactBlocks facts={[["Answering for", kids.length === 1 && kid?.name], ["Your name", form.anonymous ? "Not shown" : "Shown with your answers"], ["Status", state]]} />
      <div className="max-w-[720px] space-y-8">
        {form.description && <p className="whitespace-pre-line text-[14px] leading-[22px] text-ink-900">{form.description}</p>}
        {form.questions.map((q) => (
          <div key={q.id} data-q={q.id} className="space-y-4">
            {q.section_title && <div><h2 className="t-h2 text-ink-900">{q.section_title}</h2>{q.section_note && <p className="mt-1 text-[14px] text-ink-900">{q.section_note}</p>}</div>}
            <fieldset disabled={readOnly} className="min-w-0">
              <Field label={<>{q.prompt}{q.required && <span className="text-down" aria-label="required"> *</span>}</>} htmlFor={["text", "paragraph", "number", "date", "dropdown"].includes(q.kind) ? `q-${q.id}` : undefined}
                hint={q.hint ?? undefined} error={miss.has(q.id) ? "Answer this question." : undefined}>
                <Answer q={q} value={a[q.id]} set={(v) => set(q.id, v)} raw={raw[q.id] ?? ""} setRaw={(v) => setRaw((x) => ({ ...x, [q.id]: v }))} disabled={readOnly} />
              </Field>
            </fieldset>
          </div>
        ))}
        {!readOnly && (
          <div className="kc-save sticky bottom-0 flex flex-wrap items-center gap-3 bg-white py-3 lg:bottom-5">
            <p className="mr-auto text-[14px] tabular-nums text-ink-900">{error ? <Note ok={false}>{error}</Note> : `${form.questions.filter((q) => !empty(q)).length} of ${form.questions.length} answered`}</p>
            <StateButton type="button" onClick={send} state={pending ? "working" : "ready"} ready={form.mine ? "Send the changes" : "Send"} working="Sending" done="Sent" />
          </div>
        )}
        {readOnly && <p className="flex items-center gap-2 text-[14px] text-ink-900"><Icon name="lock" size={18} />{state ?? "Closed"}</p>}
      </div>
    </div>
  );
}

function Answer({ q, value, set, raw, setRaw, disabled }: { q: Q; value: unknown; set: (v: unknown) => void; raw: string; setRaw: (v: string) => void; disabled: boolean }) {
  const id = `q-${q.id}`;
  const options = q.options.map((label, i) => ({ value: String(i), label }));
  // up to five short choices side by side; more of them, or long ones, one under another
  const chips = q.options.length <= 5 && q.options.every((o) => o.length <= 40);
  switch (q.kind) {
    case "single":
      return chips ? <Choices label={q.prompt} options={options} disabled={disabled} value={value == null ? "" : String(value)} onChange={(v) => set(Number(v[0]))} />
        : <div role="radiogroup" aria-label={q.prompt} className="flex flex-col">{q.options.map((o, k) => <Radio key={k} name={`f${q.id}`} label={o} checked={value === k} onChange={() => set(k)} />)}</div>;
    case "multi": {
      const cur = (value as number[] | undefined) ?? [];
      return chips ? <Choices many label={q.prompt} options={options} disabled={disabled} value={cur.map(String)} onChange={(v) => set(v.map(Number))} />
        : <div role="group" aria-label={q.prompt} className="flex flex-col">{q.options.map((o, k) => <Checkbox key={k} label={o} checked={cur.includes(k)} onChange={(e) => set(e.target.checked ? [...cur, k] : cur.filter((x) => x !== k))} />)}</div>;
    }
    case "dropdown":
      return <Select id={id} className="sm:max-w-[360px]" value={value == null ? "" : String(value)} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))}><option value="">Choose</option>{q.options.map((o, k) => <option key={k} value={k}>{o}</option>)}</Select>;
    case "text": return <Input id={id} maxLength={300} value={(value as string) ?? ""} onChange={(e) => set(e.target.value)} />;
    case "paragraph": return <Textarea id={id} rows={4} maxLength={5000} value={(value as string) ?? ""} onChange={(e) => set(e.target.value)} />;
    case "number":
      return <Input id={id} className="w-40" inputMode="decimal" value={raw} onChange={(e) => { const v = e.target.value; setRaw(v); const t = v.trim(); set(t === "" || !Number.isFinite(Number(t)) ? null : Number(t)); }} />;
    case "date": return <Input id={id} type="date" className="w-48" value={(value as string) ?? ""} onChange={(e) => set(e.target.value || null)} />;
    case "scale": {
      const min = q.config.min ?? 1, max = q.config.max ?? 5;
      return (
        <div className="flex flex-wrap items-center gap-3 text-[14px] text-ink-900">
          {q.config.low && <span>{q.config.low}</span>}
          <Choices label={q.prompt} options={Array.from({ length: max - min + 1 }, (_, k) => ({ value: String(min + k), label: String(min + k) }))} disabled={disabled} value={value == null ? "" : String(value)} onChange={(v) => set(Number(v[0]))} />
          {q.config.high && <span>{q.config.high}</span>}
        </div>
      );
    }
    case "grid": {
      const rows = q.config.rows ?? [], cur = (value as (number | null)[] | undefined) ?? rows.map(() => null);
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead><tr><th scope="col"><span className="sr-only">Statement</span></th>{q.options.map((o, c) => <th key={c} scope="col" className="px-2 py-2 text-center">{o}</th>)}</tr></thead>
            <tbody>{rows.map((row, r) => (
              <tr key={r}><th scope="row" className="py-2 pr-3 text-left font-normal">{row}</th>{q.options.map((o, c) => (
                <td key={c} className="px-2 text-center"><input type="radio" name={`f${q.id}-${r}`} aria-label={`${row}: ${o}`} checked={cur[r] === c} onChange={() => { const n = [...cur]; n[r] = c; set(n); }} /></td>))}</tr>))}</tbody>
          </table>
        </div>
      );
    }
  }
}
