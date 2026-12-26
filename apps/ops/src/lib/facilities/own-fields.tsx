"use client";
import { useEffect, useRef, useState } from "react";
import { inputCls, labelCls } from "@/components/ui";

export type OwnField = { id: number; category: string; name: string; kind: "text" | "number" | "date" | "yesno"; required: boolean };
const key = (s: string) => s.trim().toLowerCase();

/** The institution's own fields (1139) for the category typed in the same form. */
export function OwnFields({ fields, category, values }: { fields: OwnField[]; category: string; values: Record<string, string> }) {
  const [cat, setCat] = useState(category);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const input = ref.current?.closest("form")?.querySelector<HTMLInputElement>('input[name="category"]');
    if (!input) return;
    const on = () => setCat(input.value);
    input.addEventListener("input", on);
    return () => input.removeEventListener("input", on);
  }, []);
  const mine = fields.filter((f) => key(f.category) === key(cat));
  return (
    <div ref={ref} className={mine.length ? "grid grid-cols-2 gap-2" : "hidden"}>
      <input type="hidden" name="own_fields" value="1" />
      {mine.map((f) => {
        const id = `x_${f.id}`, v = values[String(f.id)] ?? "";
        return (
          <div key={f.id}>
            <label htmlFor={id} className={labelCls}>{f.name}{f.required && " *"}</label>
            {f.kind === "yesno" ? (
              <select id={id} name={id} required={f.required} defaultValue={v} className={inputCls}><option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option></select>
            ) : (
              <input id={id} name={id} required={f.required} defaultValue={v} maxLength={200} type={f.kind === "date" ? "date" : f.kind === "number" ? "number" : "text"} step={f.kind === "number" ? "any" : undefined} className={inputCls} />
            )}
          </div>
        );
      })}
    </div>
  );
}
