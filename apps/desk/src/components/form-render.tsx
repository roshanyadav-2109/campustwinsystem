"use client";
import { useState } from "react";
import type { Field } from "@/lib/forms";
import { isVisible } from "@/lib/forms";
import { inputCls, labelCls } from "@/components/ui";

// Renders a request form from its fields. Inputs are named a_<key>; fields with a "show if" rule appear only when it holds.
export function FormRender({ fields }: { fields: Field[] }) {
  const [vals, setVals] = useState<Record<string, unknown>>({});
  const set = (k: string, v: unknown) => setVals((p) => ({ ...p, [k]: v }));
  return (
    <>
      {fields.filter((f) => f.kind !== "file" && isVisible(f, vals)).map((f) => {
        const id = `a_${f.key}`;
        return (
          <div key={f.key}>
            <label htmlFor={id} className={labelCls}>{f.label}{f.required ? "" : " (optional)"}</label>
            {f.kind === "longtext" ? <textarea id={id} name={id} rows={4} maxLength={4000} required={f.required} className={inputCls} onChange={(e) => set(f.key, e.target.value)} />
              : f.kind === "select" ? (
                <select id={id} name={id} required={f.required} defaultValue="" className={inputCls} onChange={(e) => set(f.key, e.target.value)}>
                  <option value="" disabled={f.required}>{f.required ? "Choose" : "Not applicable"}</option>
                  {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.kind === "multiselect" ? (
                <div className="space-y-1">{f.options.map((o) => <label key={o} className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name={id} value={o} className="accent-cx-text" onChange={() => set(f.key, o)} /> {o}</label>)}</div>
              ) : <input id={id} name={id} type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"} step={f.kind === "number" ? "any" : undefined} maxLength={f.kind === "student_ref" ? 40 : 300}
                  required={f.required} className={inputCls} onChange={(e) => set(f.key, e.target.value)} />}
            {f.help && <p className="mt-1 text-[12px] text-cx-faint">{f.help}</p>}
          </div>
        );
      })}
    </>
  );
}
