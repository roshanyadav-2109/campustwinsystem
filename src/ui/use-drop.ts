"use client";
import { useEffect, useRef } from "react";

// A list that opens from a button in the top bar is a <details>. This closes it on a click elsewhere, on Escape (the
// button gets the focus back) and after a link in it was followed.
export function useDrop() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const d = ref.current;
      if (!d?.open) return;
      const at = e.target as Element;
      if (!d.contains(at) || at.closest("a[href]")) d.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      const d = ref.current;
      if (e.key !== "Escape" || !d?.open) return;
      const inside = d.contains(document.activeElement);
      d.open = false;
      if (inside) d.querySelector("summary")?.focus();
    };
    document.addEventListener("click", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("click", away); document.removeEventListener("keydown", esc); };
  }, []);
  return ref;
}
