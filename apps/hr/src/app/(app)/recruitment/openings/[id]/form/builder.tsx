"use client";
import { useState, useTransition } from "react";
import { BUILTIN_FIELDS, KIND_LABEL, QUESTION_KINDS, type DraftQuestion, type Mode, type QKind } from "@/lib/apply-form";
import { btnGhost, btnPrimary, btnQuiet, inputCls, labelCls } from "@/components/ui";
import { saveForm, publishForm } from "./actions";

const blank = (): DraftQuestion => ({ label: "", help: "", kind: "short_text", required: false, options: [], on_fail: "none", ok_values: [], min_num: "", max_num: "" });
const HAS_RULE: QKind[] = ["single", "multi", "yes_no", "number"];
type Msg = { ok?: string; error?: string; go?: string } | null;

export function FormBuilder({ opening, initial, published }: {
  opening: number; published: boolean;
  initial: { builtin: Record<string, Mode>; intro: string; questions: DraftQuestion[] };
}) {
  const [builtin, setBuiltin] = useState<Record<string, Mode>>(initial.builtin);
  const [intro, setIntro] = useState(initial.intro);
  const [qs, setQs] = useState<DraftQuestion[]>(initial.questions);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const upd = (i: number, p: Partial<DraftQuestion>) => setQs((a) => a.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const move = (i: number, d: number) => setQs((a) => { const b = [...a]; const j = i + d; if (j < 0 || j >= b.length) return a; [b[i], b[j]] = [b[j], b[i]]; return b; });
  const choices = (q: DraftQuestion) => (q.kind === "yes_no" ? ["Yes", "No"] : q.options.map((o) => o.trim()).filter(Boolean));

  const run = (fn: () => Promise<Msg>) => start(async () => { setMsg(null); setMsg((await fn()) ?? {}); });
  const save = () => saveForm({ opening, builtin, intro, questions: qs });

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="fb-intro" className={labelCls}>Note shown above the form (optional)</label>
        <textarea id="fb-intro" rows={2} maxLength={1500} value={intro} onChange={(e) => setIntro(e.target.value)} className={inputCls} />
      </div>
      <div>
        <p className="text-[13px] font-medium text-cx-text">Standard fields</p>
        <p className="text-[12.5px] text-cx-muted">Name and email are always asked.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {BUILTIN_FIELDS.map(([k, l]) => (
            <div key={k} className="flex items-center justify-between gap-3 rounded-md border border-cx-line px-3 py-2 text-[13.5px]">
              <span>{l}</span>
              <select aria-label={l} value={builtin[k] ?? "optional"} onChange={(e) => setBuiltin((b) => ({ ...b, [k]: e.target.value as Mode }))} className="rounded border border-cx-line-strong bg-cx-card px-2 py-1 text-[13px]">
                <option value="required">Required</option><option value="optional">Optional</option><option value="hidden">Not asked</option>
              </select>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <p className="text-[13px] font-medium text-cx-text">Your questions ({qs.length} of 40)</p>
        {qs.map((q, i) => (
          <div key={i} className="rounded-md border border-cx-line bg-cx-raised p-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <div><label htmlFor={`q-l-${i}`} className={labelCls}>Question</label><input id={`q-l-${i}`} value={q.label} maxLength={300} onChange={(e) => upd(i, { label: e.target.value })} className={inputCls} /></div>
              <div><label htmlFor={`q-k-${i}`} className={labelCls}>Type</label>
                <select id={`q-k-${i}`} value={q.kind} onChange={(e) => upd(i, { kind: e.target.value as QKind, ok_values: [], on_fail: "none" })} className={inputCls}>
                  {QUESTION_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select></div>
            </div>
            <div className="mt-2"><label htmlFor={`q-h-${i}`} className={labelCls}>Help text (optional)</label><input id={`q-h-${i}`} value={q.help} maxLength={500} onChange={(e) => upd(i, { help: e.target.value })} className={inputCls} /></div>
            {(q.kind === "single" || q.kind === "multi") && (
              <div className="mt-2"><label htmlFor={`q-o-${i}`} className={labelCls}>Choices, one on each line</label>
                <textarea id={`q-o-${i}`} rows={3} value={q.options.join("\n")} onChange={(e) => upd(i, { options: e.target.value.split("\n"), ok_values: [] })} className={inputCls} /></div>
            )}
            <label className="mt-2 flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" checked={q.required} onChange={(e) => upd(i, { required: e.target.checked })} className="h-4 w-4 rounded border-cx-line-strong" /> Candidates must answer</label>
            {HAS_RULE.includes(q.kind) && (
              <div className="mt-3 rounded border border-cx-line bg-cx-card p-2.5">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="text-cx-text">Eligibility rule:</span>
                  <select aria-label="Rule" value={q.on_fail} onChange={(e) => upd(i, { on_fail: e.target.value as DraftQuestion["on_fail"] })} className="rounded border border-cx-line-strong bg-cx-card px-2 py-1">
                    <option value="none">None</option><option value="flag">Flag the application when the answer does not match</option><option value="reject">Turn the application down automatically when it does not match</option>
                  </select>
                </div>
                {q.on_fail !== "none" && q.kind !== "number" && (
                  <div className="mt-2 text-[13px]">
                    <p className="text-cx-muted">Accepted answers (anything else {q.on_fail === "reject" ? "is turned down" : "is flagged"}):</p>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                      {choices(q).map((c) => (
                        <label key={c} className="flex items-center gap-1.5"><input type="checkbox" checked={q.ok_values.includes(c)} onChange={(e) => upd(i, { ok_values: e.target.checked ? [...q.ok_values, c] : q.ok_values.filter((x) => x !== c) })} className="h-4 w-4" />{c}</label>
                      ))}
                    </div>
                  </div>
                )}
                {q.on_fail !== "none" && q.kind === "number" && (
                  <div className="mt-2 flex flex-wrap gap-3 text-[13px]">
                    <div><label htmlFor={`q-mn-${i}`} className={labelCls}>Smallest accepted</label><input id={`q-mn-${i}`} type="number" step="any" value={q.min_num} onChange={(e) => upd(i, { min_num: e.target.value })} className={inputCls} /></div>
                    <div><label htmlFor={`q-mx-${i}`} className={labelCls}>Largest accepted</label><input id={`q-mx-${i}`} type="number" step="any" value={q.max_num} onChange={(e) => upd(i, { max_num: e.target.value })} className={inputCls} /></div>
                  </div>
                )}
              </div>
            )}
            <div className="mt-3 flex items-center gap-2">
              <span className="mr-auto text-[12.5px] text-cx-muted">{KIND_LABEL[q.kind]}</span>
              <button type="button" className={btnQuiet} onClick={() => move(i, -1)} disabled={i === 0}>Up</button>
              <button type="button" className={btnQuiet} onClick={() => move(i, 1)} disabled={i === qs.length - 1}>Down</button>
              <button type="button" className={btnQuiet} onClick={() => setQs((a) => a.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </div>
        ))}
        <button type="button" className={btnGhost} disabled={qs.length >= 40} onClick={() => setQs((a) => [...a, blank()])}>Add a question</button>
      </div>

      {msg?.error && <p role="alert" className="text-[13px] text-cx-bad">{msg.error}</p>}
      {msg?.ok && <p role="status" className="text-[13px] text-cx-ok">{msg.ok}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} className={btnPrimary} onClick={() => run(save)}>{pending ? "Saving" : "Save the form"}</button>
        {published
          ? <button type="button" disabled={pending} className={btnGhost} onClick={() => run(() => publishForm(opening, false))}>Take it down (back to draft)</button>
          : <button type="button" disabled={pending} className={btnGhost} onClick={() => run(async () => { const r = await save(); return r?.error ? r : publishForm(opening, true); })}>Save and publish</button>}
      </div>
      <p className="text-[12.5px] text-cx-muted">Until a form is published, candidates see the standard form. Changes to a live form apply at once; answers already given keep the wording they were given under.</p>
    </div>
  );
}
