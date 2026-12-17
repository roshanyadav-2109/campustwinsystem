"use client";
import { useState } from "react";
import type { Question } from "@/lib/portal";
import { OPS, STANDARD_KEYS, type Cond } from "@/lib/conditions";
import { inputBase, btnGhost, btnQuiet } from "@/components/ui";

const TYPES: [Question["type"], string][] = [["text", "Short answer"], ["textarea", "Long answer"], ["number", "Number"], ["date", "Date"], ["select", "Choice"], ["yesno", "Yes or no"], ["section", "Section heading"]];
const keyOf = (label: string, taken: string[]) => {
  const base = (label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "q$1") || "q").slice(0, 30);
  let k = base, n = 2;
  while (taken.includes(k) || STANDARD_KEYS.some(([s]) => s === k)) k = `${base}_${n++}`;
  return k;
};
type Doc = { kind: string; label: string; required?: boolean; show_if?: Cond | null };

// "Show only if ..." / "Needed only if ...": an earlier question (or a standard field), how to compare, and the value.
function CondEdit({ label, c, earlier, onChange }: { label: string; c: Cond | null | undefined; earlier: [string, string][]; onChange: (c: Cond | null) => void }) {
  const on = !!c?.key;
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px] text-cx-text-2">
      <label className="flex items-center gap-1.5"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? { key: earlier[0]?.[0] ?? "programme", op: "eq", value: "" } : null)} className="h-4 w-4 accent-cx-text" /> {label}</label>
      {on && (
        <>
          <select aria-label="Earlier answer" value={c!.key} onChange={(e) => onChange({ ...c!, key: e.target.value })} className={`${inputBase} max-w-[220px]`}>
            {earlier.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select aria-label="How to compare" value={c!.op} onChange={(e) => onChange({ ...c!, op: e.target.value as Cond["op"] })} className={inputBase}>{OPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {!["filled", "empty"].includes(c!.op) && <input aria-label="Value" value={c!.value ?? ""} onChange={(e) => onChange({ ...c!, value: e.target.value })} placeholder="value" className={`${inputBase} w-40`} />}
        </>
      )}
    </div>
  );
}

// The form's own questions (beyond the standard fields every form asks), section headings, and the documents it will ask for. Kept as JSON
// in hidden inputs; the database checks keys, types, options and conditions again (adm.save_form).
export function Builder({ fields: f0, documents: d0 }: { fields: Question[]; documents: Doc[] }) {
  const [fields, setFields] = useState<Question[]>(f0);
  const [docs, setDocs] = useState<Doc[]>(d0);
  // keys as they will be saved (new questions get one from their label)
  const keys: string[] = [];
  for (const q of fields) keys.push(q.key || keyOf(q.label, [...keys, ...fields.map((x) => x.key).filter(Boolean)]));
  const earlierOf = (i: number): [string, string][] => [
    ...fields.slice(0, i).map((q, j) => [keys[j], q.label || keys[j]] as [string, string]).filter((_, j) => fields[j].type !== "section"),
    ...STANDARD_KEYS,
  ];
  const setF = (i: number, p: Partial<Question>) => setFields(fields.map((q, j) => (j === i ? { ...q, ...p } : q)));
  return (
    <div className="space-y-5">
      <input type="hidden" name="fields" value={JSON.stringify(fields.map((q, i) => ({
        ...q, key: keys[i], options: q.type === "select" ? (q.options ?? []).filter(Boolean) : undefined, required: q.type === "section" ? false : !!q.required,
        show_if: q.show_if?.key ? q.show_if : undefined, required_if: q.type !== "section" && q.required_if?.key ? q.required_if : undefined })))} />
      <input type="hidden" name="documents" value={JSON.stringify(docs.filter((d) => d.label.trim()).map((d, i) => ({ ...d, kind: d.kind || keyOf(d.label, docs.map((x, j) => (j === i ? "" : x.kind))), show_if: d.show_if?.key ? d.show_if : undefined })))} />
      <div>
        <p className="mb-2 text-[13px] font-medium text-cx-text-2">Extra questions</p>
        <ul className="space-y-3">
          {fields.map((q, i) => (
            <li key={i} className={`space-y-2 rounded-md border border-cx-line p-3 ${q.type === "section" ? "bg-cx-raised" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <input aria-label="Question" value={q.label} onChange={(e) => setF(i, { label: e.target.value })} maxLength={200} placeholder={q.type === "section" ? "Section heading" : "Question"} className={`${inputBase} min-w-[220px] flex-1`} />
                <select aria-label="Answer type" value={q.type} onChange={(e) => setF(i, { type: e.target.value as Question["type"] })} className={inputBase}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                {q.type === "select" && <input aria-label="Options" value={(q.options ?? []).join(", ")} onChange={(e) => setF(i, { options: e.target.value.split(",").map((x) => x.trim()) })} placeholder="Options, comma separated" className={`${inputBase} w-56`} />}
                {q.type !== "section" && <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" checked={!!q.required} onChange={(e) => setF(i, { required: e.target.checked })} className="h-4 w-4 accent-cx-text" /> Needed</label>}
                <button type="button" onClick={() => setFields(fields.filter((_, j) => j !== i))} className={btnQuiet}>Remove</button>
              </div>
              <CondEdit label={q.type === "section" ? "Show this section only if" : "Show this question only if"} c={q.show_if} earlier={earlierOf(i)} onChange={(c) => setF(i, { show_if: c })} />
              {q.type !== "section" && !q.required && <CondEdit label="Needed only if" c={q.required_if} earlier={earlierOf(i)} onChange={(c) => setF(i, { required_if: c })} />}
            </li>
          ))}
        </ul>
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => setFields([...fields, { key: "", label: "", type: "text" }])} className={btnGhost}>Add a question</button>
          <button type="button" onClick={() => setFields([...fields, { key: "", label: "", type: "section" }])} className={btnGhost}>Add a section heading</button>
        </div>
      </div>
      <div>
        <p className="mb-2 text-[13px] font-medium text-cx-text-2">Documents to ask for</p>
        <ul className="space-y-2">
          {docs.map((d, i) => (
            <li key={i} className="space-y-2 rounded-md border border-cx-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input aria-label="Document" value={d.label} onChange={(e) => setDocs(docs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} maxLength={120} placeholder="Class 12 marksheet" className={`${inputBase} min-w-[220px] flex-1`} />
                <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" checked={!!d.required} onChange={(e) => setDocs(docs.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)))} className="h-4 w-4 accent-cx-text" /> Needed</label>
                <button type="button" onClick={() => setDocs(docs.filter((_, j) => j !== i))} className={btnQuiet}>Remove</button>
              </div>
              <CondEdit label="Ask only if" c={d.show_if} earlier={earlierOf(fields.length)} onChange={(c) => setDocs(docs.map((x, j) => (j === i ? { ...x, show_if: c } : x)))} />
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setDocs([...docs, { kind: "", label: "", required: true }])} className={`${btnGhost} mt-2`}>Add a document</button>
      </div>
    </div>
  );
}
