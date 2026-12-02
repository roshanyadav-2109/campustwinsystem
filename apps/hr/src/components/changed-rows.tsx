"use client";
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

// For a grid form whose fields are named "<field>.<row id>": on submit it writes which rows changed
// (as "<group>:<id>", group "opt" for the fields listed in `opt`, else "ids") into a hidden field,
// so only changed rows are sent. Shows how many rows have changes, next to one Save button.
export function ChangedRows({ opt, label }: { opt: string[]; label: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(0);
  const { pending } = useFormStatus();
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const changed = () => {
      const out = new Set<string>();
      for (const el of Array.from(form.elements)) {
        const m = /^(\w+)\.(\d+)$/.exec((el as HTMLInputElement).name ?? "");
        if (!m) continue;
        let diff = false;
        if (el instanceof HTMLInputElement && el.type === "checkbox") diff = el.checked !== el.defaultChecked;
        else if (el instanceof HTMLInputElement && el.type !== "hidden") diff = el.value !== el.defaultValue;
        else if (el instanceof HTMLSelectElement) diff = Array.from(el.options).some((o) => o.selected !== o.defaultSelected);
        if (diff) out.add(`${opt.includes(m[1]) ? "opt" : "ids"}:${m[2]}`);
      }
      return out;
    };
    const count = () => setN(new Set([...changed()].map((k) => k.split(":")[1])).size);
    const submit = () => {
      const h = form.querySelector<HTMLInputElement>("input[name=changed]");
      if (h) h.value = [...changed()].join(",");
    };
    form.addEventListener("input", count);
    form.addEventListener("change", count);
    form.addEventListener("submit", submit, true);
    count();
    const later = setTimeout(count, 1000);
    return () => { clearTimeout(later); form.removeEventListener("input", count); form.removeEventListener("change", count); form.removeEventListener("submit", submit, true); };
  }, [opt, pending]);
  return (
    <span ref={ref} className="inline-flex items-center gap-3">
      <input type="hidden" name="changed" />
      <span aria-live="polite" className="text-[13px] text-cx-text-2">{pending ? "Saving…" : n ? `${n} ${n === 1 ? "person" : "people"} changed` : "No changes yet"}</span>
      <button type="submit" disabled={pending || n === 0} className="inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-cx-text px-3 text-[13px] font-medium text-white transition-colors hover:bg-black disabled:opacity-50">{label}</button>
    </span>
  );
}
