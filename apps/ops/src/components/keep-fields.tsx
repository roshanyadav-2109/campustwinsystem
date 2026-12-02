"use client";
import { useEffect, useRef } from "react";

// Put inside a form: after the form is cleared on a successful save, the named fields get their last values back, so
// the next entry needs only what changes (the direction at a gate, the department at the store counter).
export function KeepFields({ names }: { names: string[] }) {
  const ref = useRef<HTMLSpanElement>(null);
  const key = names.join(",");
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const list = key.split(",");
    const onReset = () => {
      const kept = list.map((n) => [n, (form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null)?.value ?? null] as const);
      setTimeout(() => {
        for (const [n, v] of kept) {
          const el = form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null;
          if (el && v !== null && "value" in el) el.value = v;
        }
      }, 0);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [key]);
  return <span ref={ref} hidden />;
}
