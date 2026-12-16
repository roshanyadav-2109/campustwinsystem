"use client";
import { useState } from "react";
import type { Question } from "@/lib/portal";
import { inputBase, btnGhost, btnQuiet } from "@/components/ui";

const TYPES: [Question["type"], string][] = [["text", "Short answer"], ["textarea", "Long answer"], ["number", "Number"], ["date", "Date"], ["select", "Choice"], ["yesno", "Yes or no"]];
const keyOf = (label: string, taken: string[]) => {
  const base = (label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "q$1") || "q").slice(0, 30);
  let k = base, n = 2;
  while (taken.includes(k)) k = `${base}_${n++}`;
  return k;
};

// The form's own questions (beyond the standard college fields every form asks) and the documents it will ask for. Kept as JSON in
// hidden inputs; the database checks keys, types and options again (adm.save_form).
export function Builder({ fields: f0, documents: d0 }: { fields: Question[]; documents: { kind: string; label: string; required?: boolean }[] }) {
  const [fields, setFields] = useState<Question[]>(f0);
  const [docs, setDocs] = useState(d0);
  const setF = (i: number, p: Partial<Question>) => setFields(fields.map((q, j) => (j === i ? { ...q, ...p } : q)));
  return (
    <div className="space-y-5">
      <input type="hidden" name="fields" value={JSON.stringify(fields.map((q) => ({ ...q, key: q.key || keyOf(q.label, fields.map((x) => x.key)), options: q.type === "select" ? (q.options ?? []).filter(Boolean) : undefined })))} />
      <input type="hidden" name="documents" value={JSON.stringify(docs.filter((d) => d.label.trim()).map((d, i) => ({ ...d, kind: d.kind || keyOf(d.label, docs.map((x, j) => (j === i ? "" : x.kind))) })))} />
      <div>
        <p className="mb-2 text-[13px] font-medium text-cx-text-2">Extra questions</p>
        <ul className="space-y-2">
          {fields.map((q, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <input aria-label="Question" value={q.label} onChange={(e) => setF(i, { label: e.target.value })} maxLength={200} placeholder="Question" className={`${inputBase} min-w-[220px] flex-1`} />
              <select aria-label="Answer type" value={q.type} onChange={(e) => setF(i, { type: e.target.value as Question["type"] })} className={inputBase}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              {q.type === "select" && <input aria-label="Options" value={(q.options ?? []).join(", ")} onChange={(e) => setF(i, { options: e.target.value.split(",").map((x) => x.trim()) })} placeholder="Options, comma separated" className={`${inputBase} w-56`} />}
              <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" checked={!!q.required} onChange={(e) => setF(i, { required: e.target.checked })} className="h-4 w-4 accent-cx-text" /> Needed</label>
              <button type="button" onClick={() => setFields(fields.filter((_, j) => j !== i))} className={btnQuiet}>Remove</button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setFields([...fields, { key: "", label: "", type: "text" }])} className={`${btnGhost} mt-2`}>Add a question</button>
      </div>
      <div>
        <p className="mb-2 text-[13px] font-medium text-cx-text-2">Documents to ask for</p>
        <ul className="space-y-2">
          {docs.map((d, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <input aria-label="Document" value={d.label} onChange={(e) => setDocs(docs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} maxLength={120} placeholder="Class 12 marksheet" className={`${inputBase} min-w-[220px] flex-1`} />
              <label className="flex items-center gap-1.5 text-[13px] text-cx-text-2"><input type="checkbox" checked={!!d.required} onChange={(e) => setDocs(docs.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)))} className="h-4 w-4 accent-cx-text" /> Needed</label>
              <button type="button" onClick={() => setDocs(docs.filter((_, j) => j !== i))} className={btnQuiet}>Remove</button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setDocs([...docs, { kind: "", label: "", required: true }])} className={`${btnGhost} mt-2`}>Add a document</button>
      </div>
    </div>
  );
}
