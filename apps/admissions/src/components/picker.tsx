"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Face, SourceMark } from "@/components/dash/marks";
import { Icon, type IconName } from "@/components/icons";

// Our own drop-down, because the browser's plain list cannot show pictures: a source comes with its logo, a colleague with their face (owner, 28 Dec 2026).
export type Mark = { source: string } | { face: string | null } | { icon: IconName } | { tint: string };
export type Option = [value: string, text: string, mark?: Mark];

export function MarkOf({ mark, text, size = 22 }: { mark?: Mark; text: string; size?: number }) {
  if (!mark) return null;
  if ("source" in mark) return <span className="flex shrink-0 items-center justify-center" style={{ width: size }}><SourceMark kind={mark.source} name={text} size={size - 4} /></span>;
  if ("face" in mark) return <Face name={text} photo={mark.face} size={size} />;
  if ("tint" in mark) return <span aria-hidden="true" className={`shrink-0 rounded-[4px] ${mark.tint}`} style={{ width: size - 8, height: size - 8 }} />;
  return <span className="flex shrink-0 justify-center text-cx-text-2" style={{ width: size }}><Icon name={mark.icon} size={size - 5} /></span>;
}

export function Picker({ id, label, value, options, onPick, icon, disabled, className, wide }: { id?: string; label?: string; value: string; options: Option[]; onPick: (v: string) => void; icon?: IconName; disabled?: boolean; className: string; wide?: boolean }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [side, setSide] = useState({ right: false, up: false });
  const box = useRef<HTMLSpanElement>(null), btn = useRef<HTMLButtonElement>(null), list = useId();
  const now = options.find(([v]) => v === value) ?? options[0], find = options.length > 9;
  const shown = q ? options.filter(([, t]) => t.toLowerCase().includes(q.toLowerCase())) : options;
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", out);
    const first = box.current?.querySelector<HTMLElement>(find ? "input" : "[aria-selected=true]") ?? box.current?.querySelector<HTMLElement>("[role=option]");
    first?.focus({ preventScroll: true }); box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    return () => document.removeEventListener("pointerdown", out);
  }, [open, find]);
  const show = () => { const r = btn.current!.getBoundingClientRect(); setSide({ right: r.left + 280 > window.innerWidth && r.right > 280, up: window.innerHeight - r.bottom < 300 && r.top > 320 }); setQ(""); setOpen(true); };
  const close = () => { setOpen(false); btn.current?.focus(); };
  const keys = (e: React.KeyboardEvent) => {
    if (!open) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); show(); } return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "Tab") { setOpen(false); return; }
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])], at = all.indexOf(document.activeElement as HTMLElement);
    const to = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" && at >= 0 ? 0 : e.key === "End" && at >= 0 ? all.length - 1 : null;
    if (to !== null) { e.preventDefault(); all[Math.max(0, Math.min(all.length - 1, to))]?.focus(); }
    else if (e.key === "Enter" && at < 0) { e.preventDefault(); all[0]?.click(); }
  };
  return (
    <span ref={box} className={`relative ${wide ? "block w-full" : "inline-flex w-full sm:w-auto"}`} onKeyDown={keys}>
      <button ref={btn} id={id} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? list : undefined} aria-label={label ? `${label}: ${now?.[1] ?? ""}` : undefined} onClick={() => (open ? close() : show())} className={`flex items-center gap-2 text-left ${className}`}>
        {now?.[2] && now[0] !== "" ? <MarkOf mark={now[2]} text={now[1]} size={20} /> : icon && <Icon name={icon} size={16} className="text-cx-text-2" />}
        <span className="min-w-0 flex-1 truncate">{now?.[1]}</span><Icon name="chevron-down" size={14} className="text-cx-text-2" />
      </button>
      {open && (
        <span className={`edge absolute z-50 block w-[270px] max-w-[calc(100vw-32px)] rounded-xl bg-white p-1.5 text-cx-text shadow-[0_10px_34px_rgb(16_28_90/0.16)] ${side.right ? "right-0" : "left-0"} ${side.up ? "bottom-full mb-1.5" : "top-full mt-1.5"}`}>
          {find && <span className="filter-grey mb-1.5 flex h-9 items-center gap-2 rounded-lg px-2.5"><Icon name="search" size={15} className="text-cx-text-2" /><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder="Search" className="min-w-0 flex-1 bg-transparent text-[13px] !outline-none" /></span>}
          <span id={list} role="listbox" aria-label={label} className="block max-h-[288px] overflow-y-auto">
            {shown.map(([v, t, mark]) => (
              <button key={v} type="button" role="option" tabIndex={-1} aria-selected={v === value} onClick={() => { close(); if (v !== value) onPick(v); }} className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] !outline-none hover:bg-cx-hover focus:bg-cx-hover ${v === value ? "bg-cx-sel font-medium" : ""}`}>
                <MarkOf mark={mark} text={t} /><span className="min-w-0 flex-1">{t}</span>{v === value && <Icon name="check" size={15} className="text-cx-blue" />}
              </button>
            ))}
            {!shown.length && <span className="block px-3 py-4 text-center text-[13px] text-cx-text-2">Nothing found</span>}
          </span>
        </span>
      )}
    </span>
  );
}

/** The same inside a form: a hidden real field carries the choice, so "required" and saving work as before. */
export function PickField({ id, name, options, defaultValue = "", required, className }: { id: string; name: string; options: Option[]; defaultValue?: string; required?: boolean; className: string }) {
  const [v, setV] = useState(defaultValue), field = useRef<HTMLSelectElement>(null);
  useEffect(() => { const f = field.current?.form, back = () => setV(defaultValue); f?.addEventListener("reset", back); return () => f?.removeEventListener("reset", back); }, [defaultValue]);
  return (
    <span className="relative block">
      <select ref={field} name={name} required={required} value={v} onChange={(e) => setV(e.target.value)} tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-0">{options.map(([o, t]) => <option key={o} value={o}>{t}</option>)}</select>
      <Picker id={id} value={v} options={options} onPick={setV} className={`${className} relative w-full`} wide />
    </span>
  );
}
