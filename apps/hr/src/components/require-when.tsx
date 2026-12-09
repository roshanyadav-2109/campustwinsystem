"use client";
import { useEffect, useRef } from "react";

// Marks the controls inside that carry data-req as required only while the select named `field` has one of the values
// (the red asterisk follows the required attribute).
export function RequireWhen({ field, values, children, className }: { field: string; values: string[]; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current, form = box?.closest("form");
    if (!box || !form) return;
    const sync = () => {
      const el = form.elements.namedItem(field) as HTMLSelectElement | null;
      const on = !!el && values.includes(el.value);
      for (const i of Array.from(box.querySelectorAll<HTMLInputElement>("[data-req]"))) i.required = on;
    };
    sync();
    form.addEventListener("change", sync);
    return () => form.removeEventListener("change", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, values.join(",")]);
  return <div ref={ref} className={className}>{children}</div>;
}
