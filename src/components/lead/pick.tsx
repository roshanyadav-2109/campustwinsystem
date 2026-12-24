"use client";
// One of many (a student, a teacher): type a few letters, press the name. A short list is in view at once. The chosen one stands
// alone until it is changed.
import { useId, useState } from "react";
import { Btn, Fld, Input } from "@/ui/parts";

export type Option = { value: string; label: string; help?: string };
export function PickOne({ label, options, value, onChange, placeholder = "Type a name", max = 6 }: { label: string; options: Option[]; value: string; onChange: (value: string) => void; placeholder?: string; max?: number }) {
  const id = useId();
  const [q, setQ] = useState("");
  const now = options.find((o) => o.value === value);
  if (now) return (
    <Fld label={label}>
      <div className="flex items-center gap-3 rounded-[8px] bg-[var(--k-on)] py-1.5 pl-4 pr-1.5"><span className="min-w-0 flex-1 font-semibold">{now.label}{now.help && <small className="block font-normal">{now.help}</small>}</span><Btn size={28} onClick={() => { onChange(""); setQ(""); }}>Change</Btn></div>
    </Fld>
  );
  const needle = q.trim().toLowerCase();
  const list = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options.length <= max * 2 ? options : [];
  return (
    <Fld label={label} htmlFor={id}>
      {options.length > max && <Input id={id} type="search" required autoComplete="off" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />}
      {(needle || list.length > 0) && (
        <ul className="mt-2 space-y-1" aria-label={label}>
          {list.slice(0, options.length <= max * 2 ? max * 2 : max).map((o) => (
            <li key={o.value}><button type="button" className="flex min-h-[40px] w-full items-center justify-between gap-3 rounded-[8px] bg-panel px-4 py-1.5 text-left hover:bg-[var(--k-onh)]" onClick={() => onChange(o.value)}><span>{o.label}</span>{o.help && <span className="text-right">{o.help}</span>}</button></li>
          ))}
          {needle && !list.length && <li>Nobody of that name.</li>}
          {needle && list.length > max && options.length > max * 2 && <li>{list.length - max} more. Type more letters.</li>}
        </ul>
      )}
    </Fld>
  );
}
