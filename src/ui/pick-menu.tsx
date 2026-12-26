"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/ui/icon";

/** A block's own choice at its top right ("Semester 7", "All semesters"), looking like the time-span menu. The page keeps the
 *  choice; the block's figure and graph follow it (owner, 27 Dec 2026). */
export function PickMenu({ label, value, options, onChange }: { /** for screen readers */ label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="ct-period">
      <button type="button" aria-label={`${label}: ${options.find((o) => o.value === value)?.label ?? ""}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {options.find((o) => o.value === value)?.label}<Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <ul role="listbox" aria-label={label}>
          {options.map((o) => <li key={o.value} role="option" aria-selected={o.value === value}><button type="button" onClick={() => { setOpen(false); onChange(o.value); }}>{o.label}</button></li>)}
        </ul>
      )}
    </div>
  );
}
