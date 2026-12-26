"use client";
import { useEffect, useId, useRef, useState } from "react";
import { COUNTRIES, HOME, countryName, countryOf, phoneProblem, splitPhone } from "@/lib/phone";
import { Flag } from "@/ui/phone";
import { Icon } from "@/ui/icon";

/** A phone number typed with its country: the flag and code open the list of countries, and the box takes only as many
 *  digits as that country allows. A pasted "+971 50 ..." picks its own country. The value is as lib/phone keeps it. */
export function PhoneInput({ id, value, onChange, disabled, readOnly, required, name, label }: {
  id?: string; value: string; onChange: (v: string) => void; disabled?: boolean; readOnly?: boolean; required?: boolean; name?: string; /** only where the form has no label of its own */ label?: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const [left, setLeft] = useState(false);
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), err = useId();
  const now = splitPhone(value, picked ?? undefined);
  const iso = value.trim() ? now?.iso ?? HOME : picked ?? HOME, c = countryOf(iso);
  const text = now ? now.national : value; // something that is not one number stays as it was written until it is changed
  const locked = disabled || readOnly;
  const keep = (code: string, digits: string) => onChange(!digits ? "" : code === HOME ? digits : `+${countryOf(code).dial}${digits}`);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const type = (raw: string) => {
    const p = /^\s*(\+|00)/.test(raw) ? splitPhone(raw) : null;
    if (p?.national) { setPicked(p.iso); keep(p.iso, p.national.slice(0, Math.max(...countryOf(p.iso).lengths))); return; }
    const max = Math.max(...c.lengths);
    let d = raw.replace(/\D/g, "");
    if (d.length > max && d.startsWith(c.dial)) d = d.slice(c.dial.length);
    if (d.length > max && d.startsWith("0")) d = d.slice(1);
    keep(iso, d.slice(0, max));
  };
  const pick = (code: string) => { setPicked(code); setOpen(false); setFind(""); keep(code, now ? now.national.slice(0, Math.max(...countryOf(code).lengths)) : ""); input.current?.focus(); };
  const problem = left && value.trim() ? phoneProblem(value, "The number") : null;
  const q = find.trim().toLowerCase();
  const list = !open ? [] : COUNTRIES.map((x) => ({ ...x, name: countryName(x.iso) })).sort((a, b) => Number(b.iso === HOME) - Number(a.iso === HOME) || a.name.localeCompare(b.name))
    .filter((x) => !q || x.name.toLowerCase().includes(q) || `+${x.dial}`.startsWith(q.startsWith("+") ? q : `+${q}`))
    .sort((a, b) => (q ? Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) : 0));

  return (
    <div ref={box} className="ct-phin" onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}>
      <div className="ct-input ct-phin-row" data-bad={problem ? "" : undefined} data-off={locked ? "" : undefined}>
        <button type="button" disabled={locked} aria-haspopup="dialog" aria-expanded={open} aria-label={`Country: ${countryName(iso)}, +${c.dial}`} onClick={() => setOpen((o) => !o)}>
          <Flag iso={iso} size={21} /><span>+{c.dial}</span><Icon name="chevron-down" size={12} />
        </button>
        <input ref={input} id={id} name={name} type="tel" inputMode="tel" autoComplete="tel-national" value={text} placeholder={label} aria-label={label} disabled={disabled} readOnly={readOnly} required={required}
          aria-invalid={!!problem} aria-describedby={problem ? err : undefined} onChange={(e) => { setLeft(false); type(e.target.value); }} onBlur={() => setLeft(true)} />
      </div>
      {problem && <p id={err} role="alert" className="ct-phin-bad">{problem}</p>}
      {open && (
        <div className="ct-phin-list" role="dialog" aria-label="Choose the country">
          <input type="search" autoFocus placeholder="Country or code" aria-label="Country or code" value={find} onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (list[0]) pick(list[0].iso); } }} />
          <ul>{list.map((x) => <li key={x.iso}><button type="button" aria-current={x.iso === iso || undefined} onClick={() => pick(x.iso)}><Flag iso={x.iso} size={21} /><span>{x.name}</span><small>+{x.dial}</small></button></li>)}
            {!list.length && <li>No country found</li>}</ul>
        </div>
      )}
    </div>
  );
}
