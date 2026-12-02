"use client";
import { useEffect, useRef } from "react";

// Put inside a GET filter form: a changed drop-down applies the filter at once, without the Show button.
// Choosing a class clears the section, so the two never disagree.
export function SubmitOnChange() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const onChange = (e: Event) => {
      const el = e.target as HTMLSelectElement;
      if (el.tagName !== "SELECT") return;
      if (el.name === "class") { const sec = form.elements.namedItem("section"); if (sec instanceof HTMLSelectElement) sec.value = ""; }
      form.requestSubmit();
    };
    form.addEventListener("change", onChange);
    return () => form.removeEventListener("change", onChange);
  }, []);
  return <span ref={ref} hidden />;
}
