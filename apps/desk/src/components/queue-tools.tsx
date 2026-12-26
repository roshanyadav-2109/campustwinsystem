"use client";
import { useEffect, useRef, useState } from "react";
import { ActionForm, type ActionResult } from "@/components/action-form";
import { inputBase, btnGhost } from "@/components/ui";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;
const BOX = 'input[type=checkbox][name=ids][form=bulk]';

// One action for many requests: tick rows in the list (their boxes belong to this form), then take, assign, move,
// set the status or the priority. Choosing an option applies it straight away; nothing is deleted and every change
// can be undone the same way.
export function BulkBar({ action, agents, teams, total }: { action: Action; agents: { id: string; name: string }[]; teams: { id: number; name: string }[]; total: number }) {
  const [n, setN] = useState(0);
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>(BOX)];
  useEffect(() => {
    const on = (e: Event) => { if ((e.target as Element).matches?.(BOX)) setN(boxes().filter((x) => x.checked).length); };
    document.addEventListener("change", on);
    return () => document.removeEventListener("change", on);
  }, []);
  const all = (on: boolean) => { const b = boxes(); b.forEach((x) => { x.checked = on; }); setN(on ? b.length : 0); };
  const clear = () => all(false);
  const go = (form: HTMLFormElement | null, what: string, value: string) => {
    if (!form || !value && what !== "assign" && what !== "team") return;
    (form.elements.namedItem("do") as HTMLInputElement).value = what;
    (form.elements.namedItem("value") as HTMLInputElement).value = value;
    form.requestSubmit();
  };
  const sel = `${inputBase} h-8 w-auto`;
  const pick = (what: string) => (e: React.ChangeEvent<HTMLSelectElement>) => { const v = e.target.value; e.target.value = "*"; if (v !== "*") go(e.target.form, what, v); };
  if (!total) return null;
  return (
    <ActionForm action={action} id="bulk" onOk={clear} className={n ? "sticky top-16 z-10 rounded-[10px] border border-cx-line-strong bg-white px-3 py-2 shadow-[0_4px_16px_rgba(0,0,0,0.08)] max-lg:top-14" : ""}>
      {/* the form stays in the page (the tick boxes belong to it); its buttons come only once something is ticked */}
      <div hidden={!n} className={n ? "flex flex-wrap items-center gap-2 text-[13px]" : ""}>
        <input type="hidden" name="do" /><input type="hidden" name="value" />
        <label className="flex items-center gap-2 pr-1 text-cx-text-2">
          <input type="checkbox" checked={n > 0 && n === total} ref={(el) => { if (el) el.indeterminate = n > 0 && n < total; }} onChange={(e) => all(e.target.checked)} className="h-4 w-4 accent-cx-text" aria-label="Tick all on this page" />
          {n} ticked
        </label>
        <button type="button" disabled={!n} onClick={(e) => go(e.currentTarget.form, "claim", "me")} className={btnGhost}>Take</button>
        <select aria-label="Give to" disabled={!n} defaultValue="*" onChange={pick("assign")} className={sel}>
          <option value="*" disabled>Give to</option><option value="">Nobody</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select aria-label="Move to team" disabled={!n} defaultValue="*" onChange={pick("team")} className={sel}>
          <option value="*" disabled>Move to team</option><option value="">No team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select aria-label="Set the status" disabled={!n} defaultValue="*" onChange={pick("status")} className={sel}>
          <option value="*" disabled>Status</option><option value="in_progress">In progress</option><option value="waiting">Waiting for their reply</option><option value="on_hold">On hold</option><option value="resolved">Resolved</option><option value="closed">Closed</option><option value="open">Open</option>
        </select>
        <select aria-label="Set the priority" disabled={!n} defaultValue="*" onChange={pick("priority")} className={sel}>
          <option value="*" disabled>Priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option>
        </select>
        <input name="reason" maxLength={300} placeholder="Why, if someone else has it" aria-label="Why it is moving" className={`${inputBase} h-8 w-56`} />
        <button type="button" onClick={clear} className="ml-auto text-cx-text-2 hover:underline">Untick all</button>
      </div>
    </ActionForm>
  );
}

// Filters apply as soon as one is picked (no separate Apply click).
export function AutoApply() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const on = (e: Event) => { if ((e.target as Element).tagName === "SELECT") form.requestSubmit(); };
    form.addEventListener("change", on);
    return () => form.removeEventListener("change", on);
  }, []);
  return <span ref={ref} hidden />;
}

// Remembers which queue view this person last used, so the request list opens there next time (a cookie only this browser keeps).
export function RememberView({ view }: { view: string }) {
  useEffect(() => { try { document.cookie = `desk_view=${encodeURIComponent(view)}; path=/; max-age=${60 * 60 * 24 * 180}; samesite=lax`; } catch { /* not kept */ } }, [view]);
  return null;
}

// Fills the listed fields of the surrounding form from what this browser used last time, and saves them on submit
// (per-browser convenience only; nothing leaves the device). `unless`: a checkbox that, when ticked, stops the saving.
// `when`: a checkbox the person ticks to be remembered (shared computers); unticked, anything saved before is forgotten.
export function Remember({ store, fields, unless, when }: { store: string; fields: string[]; unless?: string; when?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const el = (n: string) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | null;
    try {
      const saved = JSON.parse(localStorage.getItem(store) ?? "{}") as Record<string, string | boolean>;
      if (when && Object.keys(saved).length) { const w = el(when); if (w instanceof HTMLInputElement) w.checked = true; }
      for (const f of fields) {
        const e = el(f); const v = saved[f];
        if (!e || v === undefined) continue;
        if (e instanceof HTMLInputElement && e.type === "checkbox") e.checked = !!v;
        else if (!e.value || e instanceof HTMLSelectElement) e.value = String(v);
      }
    } catch { /* nothing saved */ }
    const save = () => {
      try {
        if (unless && (el(unless) as HTMLInputElement | null)?.checked) return;
        if (when && !(el(when) as HTMLInputElement | null)?.checked) { localStorage.removeItem(store); return; }
        const out: Record<string, string | boolean> = {};
        for (const f of fields) { const e = el(f); if (e) out[f] = e instanceof HTMLInputElement && e.type === "checkbox" ? e.checked : e.value; }
        localStorage.setItem(store, JSON.stringify(out));
      } catch { /* not kept */ }
    };
    form.addEventListener("submit", save);
    return () => form.removeEventListener("submit", save);
  }, [store, fields, unless, when]);
  return <span ref={ref} hidden />;
}

// Pick a request by reference, subject or requester instead of typing its reference (merge and link). Suggestions
// come as you type; picking one fills in its reference. Typing a full reference still works.
export function RefPicker({ name, placeholder, not, className }: { name: string; placeholder: string; not: number; className: string }) {
  const [opts, setOpts] = useState<{ id: number; ref: string; subject: string; status: string }[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const list = `refs-${name}`;
  const look = (v: string) => {
    clearTimeout(timer.current);
    if (v.trim().length < 2) { setOpts([]); return; }
    timer.current = setTimeout(async () => {
      try {
        const r = await fetch(`/tickets/lookup?q=${encodeURIComponent(v.trim())}&not=${not}`);
        if (r.ok) setOpts(await r.json());
      } catch { /* no suggestions */ }
    }, 250);
  };
  return (
    <label className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] text-cx-muted">Request
      <input name={name} required list={list} placeholder={placeholder} autoComplete="off" aria-label={placeholder} onChange={(e) => look(e.target.value)} className={className} />
      <datalist id={list}>{opts.map((o) => <option key={o.id} value={o.ref} label={`${o.subject}${o.status === "resolved" || o.status === "closed" ? " (done)" : ""}`} />)}</datalist>
    </label>
  );
}

// Keys on a request list: j / k (or the arrow keys once a row is chosen) move between rows, Enter opens the request, x ticks the row,
// t takes it (when nobody has it). Ignored while typing in a field.
export function ListKeys() {
  useEffect(() => {
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-row]")];
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true]")) return;
      const all = rows();
      if (!all.length) return;
      const at = all.findIndex((r) => r.contains(document.activeElement));
      const focus = (i: number) => { const r = all[Math.max(0, Math.min(all.length - 1, i))]; r.querySelector<HTMLElement>("[data-row-link]")?.focus(); r.scrollIntoView({ block: "nearest" }); };
      if (e.key === "j" || (e.key === "ArrowDown" && at >= 0)) { e.preventDefault(); focus(at < 0 ? 0 : at + 1); }
      else if (e.key === "k" || (e.key === "ArrowUp" && at >= 0)) { e.preventDefault(); focus(at < 0 ? 0 : at - 1); }
      else if (at >= 0 && e.key === "x") { e.preventDefault(); const c = all[at].querySelector<HTMLInputElement>("input[type=checkbox]"); if (c) { c.click(); } }
      else if (at >= 0 && e.key === "t") { e.preventDefault(); all[at].querySelector<HTMLButtonElement>("[data-take] button")?.click(); }
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, []);
  return null;
}
