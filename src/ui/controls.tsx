"use client";
// The approved design's pieces that need a browser. Import them from "@/ui/kit". Styles: kit.css.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "./icon";
import { Sign } from "./marks";

// ------------------------------------------------------------------ switch
type Saved = void | boolean | { ok: boolean; error?: string };
/** Turns something on or off. onChange gets the new side and may return a promise: while it runs the switch stands where it is
 *  going and a small ring turns in the knob. If it returns false or { ok: false, error }, or throws, the switch goes back and
 *  says so. askOff: a question to ask before turning off something people use (say who loses it); turning on never asks. */
export function Switch({ checked, onChange, label, disabled, askOff, className }: {
  checked: boolean; onChange: (next: boolean) => Saved | Promise<Saved>; label: string; disabled?: boolean;
  askOff?: { title: string; text?: React.ReactNode; confirm: string }; className?: string;
}) {
  const [going, setGoing] = useState<boolean | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const on = going ?? checked;
  const run = async (next: boolean) => {
    setFailed(null); setGoing(next);
    try {
      const r = await onChange(next);
      if (r === false || (typeof r === "object" && !r.ok)) setFailed((typeof r === "object" && r.error) || "Not saved. Try again.");
    } catch { setFailed("Not saved. Try again."); }
    setGoing(null);
  };
  return (
    <span className={cn("inline-flex flex-col items-start", className)}>
      <button type="button" role="switch" className="kc-sw" aria-checked={on} aria-label={label} aria-busy={going !== null || undefined} disabled={disabled}
        onClick={() => { if (going !== null) return; if (on && askOff) setAsking(true); else void run(!on); }}>
        <i aria-hidden /><b aria-hidden>{on ? "On" : "Off"}</b>
      </button>
      <span aria-live="polite">{failed && <span className="kc-warn mt-1"><Icon name="warning-circle" size={16} />{failed}</span>}</span>
      {askOff && <ConfirmDialog open={asking} onClose={() => setAsking(false)} title={askOff.title} confirm={askOff.confirm} keep="Keep on" onConfirm={() => { setAsking(false); void run(false); }}>{askOff.text}</ConfirmDialog>}
    </span>
  );
}

// ------------------------------------------------------------------ choosing
type Box = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & { label: React.ReactNode; help?: string };
/** A tick box with its words. some: only part of what it stands for is chosen (a white dash). A bare <input type="checkbox"> looks the same. */
export function Checkbox({ label, help, some, className, ...rest }: Box & { some?: boolean }) {
  return (
    <label className={cn("kc-ck", className)}>
      <input type="checkbox" ref={(el) => { if (el) el.indeterminate = !!some; }} {...rest} />
      <span>{label}{help && <small>{help}</small>}</span>
    </label>
  );
}
/** One of several, one under another. Radios with the same `name` belong together. */
export function Radio({ label, help, className, ...rest }: Box & { name: string }) {
  return <label className={cn("kc-ck", className)}><input type="radio" {...rest} /><span>{label}{help && <small>{help}</small>}</span></label>;
}
/** Up to five choices, all in view, as blocks: soft sky and bold when chosen. many: any of several (tick boxes) instead of one. */
export function Choices({ label, name, options, value, onChange, many, required, disabled }: {
  label: string; name?: string; options: { value: string; label: string }[]; many?: boolean; required?: boolean; disabled?: boolean;
} & { value: string | string[]; onChange: (value: string[]) => void }) {
  const id = useId();
  const on = Array.isArray(value) ? value : [value];
  return (
    <div className="kc-choices" role={many ? "group" : "radiogroup"} aria-label={label}>
      {options.map((o) => (
        <label key={o.value}>
          <input type={many ? "checkbox" : "radio"} name={name ?? id} value={o.value} checked={on.includes(o.value)} disabled={disabled} required={required && !many}
            onChange={() => onChange(many ? (on.includes(o.value) ? on.filter((v) => v !== o.value) : [...on, o.value]) : [o.value])} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ the main button and its states
export type ButtonState = "ready" | "working" | "done" | "failed";
/** The main step with all its states in one size and place. Red only while it can be pressed as the main step; done has a green
 *  tick and cannot be pressed; failed has a red arrow and tries again. As wide as its longest word. */
export function StateButton({ state, ready, working, done, failed = "Try again", disabled, className, ...rest }: {
  state: ButtonState; ready: string; working: string; done: string; failed?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  const faces: Record<ButtonState, React.ReactNode> = {
    ready, working: <><Icon name="circle-notch" size={18} className="kc-spin" />{working}</>,
    done: <><Sign kind="ok" size={18} />{done}</>, failed: <><span className="text-down"><Icon name="arrow-clockwise" size={18} /></span>{failed}</>,
  };
  return (
    <button className={cn("kc-btn kc-btn-primary kc-btn-md", className)} data-state={state === "ready" ? undefined : state} disabled={disabled || state === "working" || state === "done"} {...rest}>
      <span className="grid" aria-live="polite">
        {(Object.keys(faces) as ButtonState[]).map((k) => (
          <span key={k} aria-hidden={k !== state} className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity", k === state ? "opacity-100" : "invisible opacity-0")}>{faces[k]}</span>
        ))}
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ the question
/** Asks before something that cannot be undone, or that other people will notice. confirm names what happens ("Delete 3 notices");
 *  keep is the way out and gets the focus. While busy both wait. children: at most a line or two, or one short field. */
export function ConfirmDialog({ open, onClose, onConfirm, title, confirm, keep = "Keep", busy, error, children }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; confirm: string; keep?: string; busy?: boolean; error?: string | null; children?: React.ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = box.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={box} className="kc-dialog" aria-labelledby={id} onClick={(e) => { e.stopPropagation(); const r = box.current?.getBoundingClientRect(); if (!busy && r && e.target === box.current && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) onClose(); }}
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <h2 id={id}>{title}</h2>
      {children && <div className="kc-dialog-b">{children}</div>}
      {error && <p role="alert" className="kc-warn mt-3"><Icon name="warning-circle" size={18} />{error}</p>}
      <div className="kc-dialog-e">
        <button type="button" className="kc-btn kc-btn-primary kc-btn-md" disabled={busy} onClick={onConfirm}>{confirm}</button>
        <button type="button" className="kc-btn kc-btn-ghost kc-btn-md" disabled={busy} onClick={onClose} autoFocus>{keep}</button>
      </div>
    </dialog>
  );
}

// ------------------------------------------------------------------ the side panel
let openPanels = 0;
/** Details at the right side of the page. The page stays usable, so pressing another row swaps what the panel shows: keep one
 *  panel and change its content. Escape or Close shuts it and the focus goes back to where it was. foot: one main button at most. */
export function SidePanel({ open, onClose, title, children, foot }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; foot?: React.ReactNode }) {
  const id = useId();
  const x = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLElement>(null);
  const from = useRef(0);
  const shut = useRef(onClose);
  useEffect(() => { shut.current = onClose; });
  useLayoutEffect(() => {
    if (!open) return;
    const from = document.activeElement as HTMLElement | null;
    const panel = box.current, place = panel?.parentElement;
    openPanels += 1;
    document.documentElement.setAttribute("data-ct-beside", "");
    x.current?.focus({ preventScroll: true });
    // a question open on top of the panel takes Escape first
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) shut.current(); };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      openPanels -= 1;
      if (openPanels === 0) document.documentElement.removeAttribute("data-ct-beside");
      // a picture of the panel slides away; the panel itself is gone at once
      if (panel && place?.isConnected && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const last = panel.cloneNode(true) as HTMLElement;
        last.inert = true; last.removeAttribute("role"); last.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id")); last.style.animation = "none";
        place.append(last);
        const gone = () => last.remove();
        (matchMedia("(max-width: 1023px)").matches
          ? last.animate({ transform: [panel.style.transform || "none", "translateY(100%)"] }, { duration: 220, easing: "ease-in", fill: "forwards" }) // a sheet goes back down
          : last.animate({ transform: ["none", "translateX(24px)"], opacity: [1, 0] }, { duration: 170, easing: "ease-in", fill: "forwards" })).finished.then(gone, gone);
      }
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  // on a phone the panel is a sheet from below: pulled down by its top, it closes
  const pull = (e: React.TouchEvent, end = false) => {
    const el = box.current; if (!el || !matchMedia("(max-width: 1023px)").matches) return;
    const y = e.changedTouches[0].clientY;
    if (e.type === "touchstart") { from.current = y; el.style.animation = "none"; return; }
    const by = Math.max(0, y - from.current);
    el.style.transform = by && !(end && by < 90) ? `translateY(${by}px)` : "";
    if (end && by >= 90) onClose();
  };
  return (
    <>
      <div className="kc-dim" aria-hidden onClick={onClose} />
      <section ref={box} className="kc-panel" role="dialog" aria-labelledby={id}>
        <span className="kc-grab" aria-hidden onTouchStart={pull} onTouchMove={pull} onTouchEnd={(e) => pull(e, true)} />
        <button ref={x} type="button" className="kc-panel-x" onClick={onClose}><Icon name="x" size={14} />Close</button>
        <header><h2 id={id}>{title}</h2></header>
        <div>{children}</div>
        {foot && <footer>{foot}</footer>}
      </section>
    </>
  );
}

// ------------------------------------------------------------------ marks entry
/** The box to type one mark in; put it in a <td className="kc-mkc">. All the usual input props pass through (value, onChange,
 *  onKeyDown, ref ...). problem: what is wrong, read aloud and shown on hover, with a red mark in the box. hint: a small note
 *  above the box while it is in use, such as "AB absent, EX exempt". readOnly: sent for approval, no fill. */
export function MarkCell({ label, problem, changed, hint, className, onFocus, onBlur, ...rest }: {
  label: string; problem?: string | null; changed?: boolean; hint?: string;
} & React.ComponentProps<"input">) {
  const id = useId();
  const [inUse, setInUse] = useState(false);
  return (
    <div className={cn("kc-mk", changed && "is-changed", className)} title={problem ?? undefined}>
      <input type="text" inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={problem ? true : undefined}
        aria-describedby={[hint && `${id}h`, problem && `${id}p`].filter(Boolean).join(" ") || undefined}
        onFocus={(e) => { setInUse(true); onFocus?.(e); }} onBlur={(e) => { setInUse(false); onBlur?.(e); }} {...rest} />
      {problem && <><Icon name="warning-circle" size={15} /><span id={`${id}p`} className="sr-only">{problem}</span></>}
      {hint && <span id={`${id}h`} className={inUse ? "kc-mk-hint" : "sr-only"}>{hint}</span>}
    </div>
  );
}
