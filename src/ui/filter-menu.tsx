"use client";
// Filter dropdowns drawn by us (owner, 4 Dec: the browser's own list looks bad). A filter pill opens a white panel
// with roomy rows and a tick on the chosen one. Keyboard: Enter/Space/ArrowDown opens, arrows move, Enter picks,
// Escape closes. Dates read as Today / Yesterday / Tomorrow, other days as "4 Dec 2026", picked from the same panel.
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/console/icons";

type Opt = { value: string; label: string };

function usePopover() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  return { open, setOpen, box };
}

const Tick = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg>
);

export function FilterSelect({ label, value, options, onChange, disabled, className = "" }: {
  label: string; value: string; options: Opt[]; onChange: (v: string) => void; disabled?: boolean; className?: string;
}) {
  const { open, setOpen, box } = usePopover();
  const [hi, setHi] = useState(0);
  const id = useId();
  const current = options.find((o) => o.value === value);
  const pick = (v: string) => { setOpen(false); if (v !== value) onChange(v); };
  const show = () => { setHi(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  return (
    <span ref={box} className={`ct-fm ${className}`}>
      <button type="button" className="ct-filter" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-controls={id}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); show(); return; }
          if (!open) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(options.length - 1, h + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          if (e.key === "Enter") { e.preventDefault(); const o = options[hi]; if (o) pick(o.value); }
        }}>
        <span className="ct-filter-k">{label}</span>{current?.label ?? "Choose"}<Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <ul id={id} role="listbox" aria-label={label} className="ct-fm-panel">
          {options.map((o, i) => (
            <li key={o.value} role="option" aria-selected={o.value === value}
              className={`ct-fm-opt${i === hi ? " is-hi" : ""}${o.value === value ? " is-on" : ""}`}
              onMouseEnter={() => setHi(i)} onClick={() => pick(o.value)}>
              <span className="min-w-0 flex-1 truncate">{o.label}</span>{o.value === value && <Tick />}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const shift = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const longDay = (day: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** A day filter: Today / Yesterday / Tomorrow in words, any other day as a date; another day is picked in the panel. */
export function FilterDay({ label, value, onChange, max, className = "" }: {
  label: string; value: string; onChange: (v: string) => void; max?: string; className?: string;
}) {
  const { open, setOpen, box } = usePopover();
  const today = istToday();
  const named: Opt[] = [
    { value: today, label: "Today" },
    { value: shift(today, -1), label: "Yesterday" },
    { value: shift(today, 1), label: "Tomorrow" },
  ].filter((o) => !max || o.value <= max);
  const word = named.find((o) => o.value === value)?.label ?? longDay(value);
  const pick = (v: string) => { setOpen(false); if (v && v !== value) onChange(v); };
  return (
    <span ref={box} className={`ct-fm ${className}`}>
      <button type="button" className="ct-filter" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="ct-filter-k">{label}</span>{word}<Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div role="dialog" aria-label={label} className="ct-fm-panel">
          <ul role="listbox" aria-label={label}>
            {named.map((o) => (
              <li key={o.label} role="option" aria-selected={o.value === value} className={`ct-fm-opt${o.value === value ? " is-on" : ""}`} onClick={() => pick(o.value)}>
                <span className="flex-1">{o.label}</span><span className="text-[12px] text-[var(--ct-muted)]">{longDay(o.value)}</span>{o.value === value && <Tick />}
              </li>
            ))}
          </ul>
          <label className="ct-fm-pick">
            <span>Another day</span>
            <input type="date" value={value} max={max} onChange={(e) => pick(e.target.value)} />
          </label>
        </div>
      )}
    </span>
  );
}
