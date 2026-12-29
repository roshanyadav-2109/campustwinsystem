"use client";
import { useEffect, useRef } from "react";

// Keeps the last value of a few fields on this device (for example the fee counter, the payment mode, the bank account),
// so the next form starts with them. Only a convenience: nothing breaks when the browser does not keep it.
export function Remember({ scope, fields }: { scope: string; fields: string[] }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const key = (f: string) => `fin:${scope}:${f}`;
    for (const f of fields) {
      const el = form.elements.namedItem(f);
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof RadioNodeList)) continue;
      let v: string | null = null;
      try { v = localStorage.getItem(key(f)); } catch { /* storage blocked */ }
      if (v === null) continue;
      if (el instanceof HTMLSelectElement && !Array.from(el.options).some((o) => o.value === v)) continue;
      el.value = v;
      if (el instanceof RadioNodeList) { form.dispatchEvent(new Event("change")); continue; }
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const save = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (!t?.name || !fields.includes(t.name)) return;
      try { localStorage.setItem(key(t.name), t.value); } catch { /* storage blocked */ }
    };
    form.addEventListener("change", save);
    return () => form.removeEventListener("change", save);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, fields.join(",")]);
  return <span ref={ref} hidden />;
}

// Shows its children only while a select in the same form has one of the given values (cheque fields for cheque or draft).
export function ShowWhen({ field, values, children }: { field: string; values: string[]; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current, form = box?.closest("form");
    if (!box || !form) return;
    const sync = () => {
      const el = form.elements.namedItem(field) as HTMLSelectElement | null;
      box.hidden = !el || !values.includes(el.value);
      // hidden fields are not sent with stale values
      if (box.hidden) for (const i of Array.from(box.querySelectorAll("input"))) i.value = "";
      // fields marked data-req are needed only while this part is shown
      for (const i of Array.from(box.querySelectorAll<HTMLInputElement>("[data-req]"))) i.required = !box.hidden;
    };
    sync();
    form.addEventListener("change", sync);
    return () => form.removeEventListener("change", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, values.join(",")]);
  return <div ref={ref} hidden>{children}</div>;
}

// Marks the controls inside that carry data-req as required only while the select named `field` has one of the values
// (the red asterisk follows the required attribute).
export function RequireWhen({ field, values, unless, children, className }: { field: string; values?: string[]; unless?: string[]; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current, form = box?.closest("form");
    if (!box || !form) return;
    const sync = () => {
      const el = form.elements.namedItem(field) as HTMLSelectElement | HTMLInputElement | null;
      const v = el ? el.value.trim().toUpperCase() : "";
      // `values`: needed when the field has one of them; `unless`: needed when it is filled and is none of them
      const on = !!el && (values ? values.map((x) => x.toUpperCase()).includes(v) : v !== "" && !(unless ?? []).includes(v));
      for (const i of Array.from(box.querySelectorAll<HTMLInputElement>("[data-req]"))) i.required = on;
    };
    sync();
    form.addEventListener("change", sync);
    form.addEventListener("input", sync);
    return () => { form.removeEventListener("change", sync); form.removeEventListener("input", sync); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, (values ?? []).join(","), (unless ?? []).join(",")]);
  return <div ref={ref} className={className}>{children}</div>;
}
