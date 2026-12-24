"use client";
// What every Settings and IT page is made of (approved design, 24 Dec 2026): the title with the way back to Settings, one setting in a
// row of its own, a form in groups with the group's name on the left, and the bar that keeps Save in view while something is changed.
import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { Icon, StateButton, Switch } from "@/ui/kit";
import type { useAct } from "@/components/student/records";

type Act = ReturnType<typeof useAct>;

const Home = createContext(false);
/** on: this person has a Settings home to go back to (more than one section). */
export function SettingsFrame({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <Home.Provider value={on}>{children}</Home.Provider>;
}
/** back: only for a page under a section, such as the staff list under Linked products; null: the home itself. */
export function SettingsHead({ title, actions, back }: { title: string; actions?: React.ReactNode; back?: { href: string; label: string } | null }) {
  const home = useContext(Home);
  return <PageHeader title={title} actions={actions} back={back === null ? undefined : back ?? (home ? { href: "/dashboard/settings", label: "Settings" } : undefined)} />;
}

/** Settings one under another, only as wide as a name and its switch need. */
export function SettingRows({ label, title, wide, right, children }: { label?: string; title?: string; wide?: boolean; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={label ?? title} className={`mb-9 last:mb-0 ${wide ? "" : "lg:max-w-[760px]"}`}>
      {(title || right) && <div className="mb-3 flex min-h-[34px] flex-wrap items-center gap-3">{title && <h2 className="t-h2 mr-auto text-ink-900">{title}</h2>}{right}</div>}
      <div className="grid gap-2">{children}</div>
    </section>
  );
}
/** One setting: its name, a few plain words where the name is not enough, and the control at the right end. below: under both. */
export function SettingRow({ label, help, below, children }: { label: React.ReactNode; help?: React.ReactNode; below?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="kc-sec rounded-[8px] bg-[#f4f4f4] px-[18px] py-2.5 text-ink-900">
      <div className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-2">
        <div className="min-w-0 flex-1 basis-52 text-[14px]">{label}{help && <span className="mt-0.5 block text-[12.5px] leading-[17px]">{help}</span>}</div>
        {children}
      </div>
      {below && <div className="pb-2 pt-3">{below}</div>}
    </div>
  );
}

/** A form in groups: the group's name on the left, its fields beside it, two in a row. */
export function FormGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-4 py-7 first:pt-0 lg:grid-cols-[160px_minmax(0,1fr)] min-[1341px]:grid-cols-[220px_minmax(0,1fr)]">
      <h2 className="t-h2 text-ink-900">{title}</h2>
      <div className="grid items-start gap-x-4 gap-y-6 sm:grid-cols-2 lg:max-w-[720px]">{children}</div>
    </section>
  );
}
/** A field over the full width of a FormGroup or a FormFields. */
export const Whole = ({ children }: { children: React.ReactNode }) => <div className="min-w-0 sm:col-span-2">{children}</div>;

/** Save and Undo at the foot of the window, there only while something is changed (or has just failed). */
export function SaveBar({ changed, act, onSave, onUndo, words = "Changes not saved", save = "Save", disabled, twin }: {
  changed: boolean; act: Act; onSave: () => void; onUndo?: () => void; words?: React.ReactNode; save?: string; disabled?: boolean; /** the name the Twin finds the button by */ twin?: string;
}) {
  useEffect(() => {
    if (!changed) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [changed]);
  if (!changed && !act.pending) return null;
  return (
    <div className="kc-save max-sm:bottom-24">
      {act.problem ? <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{act.problem}</p> : <p role="status">{words}</p>}
      {onUndo && <button type="button" className="kc-btn kc-btn-ghost kc-btn-md" disabled={act.pending} onClick={() => { act.setProblem(null); onUndo(); }}>Undo</button>}
      <StateButton state={act.pending ? "working" : "ready"} ready={save} working="Saving" done="Saved" disabled={disabled} onClick={onSave} data-twin={twin} />
    </div>
  );
}

/** What went wrong, beside the button that caused it. */
export function Problem({ act, className = "" }: { act: Act; className?: string }) {
  return act.problem ? <p role="alert" className={`kc-warn ${className}`}><Icon name="warning-circle" size={18} />{act.problem}</p> : null;
}

/** The fields of a form in the side panel, with its one main button under them. */
export function PanelForm({ act, onSave, save, working = "Saving", ready = true, children, more }: {
  act: Act; onSave: () => void; save: string; working?: string; ready?: boolean; children: React.ReactNode; /** beside the button */ more?: React.ReactNode;
}) {
  const { setProblem } = act;
  useEffect(() => () => setProblem(null), [setProblem]); // a problem goes with the form it belongs to
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (!act.pending) onSave(); }}>
      {children}
      <Problem act={act} />
      <div className="flex flex-wrap gap-2 pt-1">
        <StateButton type="submit" state={act.pending ? "working" : "ready"} ready={save} working={working} done="Saved" disabled={!ready} />
        {more}
      </div>
    </form>
  );
}

/** A form's values and whether anything differs from what is saved. keep: call it once saved. New data from the server starts it again. */
export function useDraft<T>(start: T) {
  const key = JSON.stringify(start);
  const [from, setFrom] = useState(key);
  const [base, setBase] = useState(start);
  const [value, set] = useState(start);
  if (key !== from) { setFrom(key); setBase(start); set(start); }
  return { value, set, base, changed: JSON.stringify(value) !== JSON.stringify(base), undo: () => set(base), keep: () => setBase(value) };
}

/** A code or a link the person has to pass on: read only, with Copy. */
export function CopyLine({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <input readOnly aria-label={label} value={value} onFocus={(e) => e.currentTarget.select()} className="kc-in min-w-0 flex-1 rounded-[8px] bg-panel px-3.5!" />
      <button type="button" className="kc-btn kc-btn-subtle kc-btn-md" onClick={() => { navigator.clipboard?.writeText(value).then(() => setCopied(true)).catch(() => {}); }}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

type Answer = { ok: boolean; error?: string };
/** An on/off setting that saves at once. It stays on its new side once saved, goes back when it could not be, and the page reads its
 *  data again. askOff: only for something people use; say who loses it. */
export function LiveSwitch({ checked, label, save, disabled, askOff }: {
  checked: boolean; label: string; save: (on: boolean) => Promise<Answer>; disabled?: boolean; askOff?: { title: string; text?: React.ReactNode; confirm: string };
}) {
  const router = useRouter();
  const [from, setFrom] = useState(checked);
  const [on, setOn] = useState(checked);
  if (from !== checked) { setFrom(checked); setOn(checked); }
  return <Switch checked={on} label={label} disabled={disabled} askOff={askOff} onChange={async (next) => { const r = await save(next); if (r.ok) { setOn(next); router.refresh(); } return r; }} />;
}

/** Two or three parts of one page, one shown at a time. The address keeps which one (#teaching), so a link can lead straight to it. */
export function Views({ label, items }: { label: string; items: { id: string; label: string; body: React.ReactNode }[] }) {
  const [at, setAt] = useState(items[0].id);
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (items.some((i) => i.id === h)) setAt(h); };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ids do not change while the page is open
  }, []);
  const now = items.find((i) => i.id === at) ?? items[0];
  return (
    <>
      {items.length > 1 && (
        <div role="tablist" aria-label={label} className="ct-tabs mb-5 overflow-x-auto">
          {items.map((i) => (
            <button key={i.id} type="button" role="tab" aria-selected={i.id === now.id} className="ct-tab shrink-0 whitespace-nowrap" onClick={() => { setAt(i.id); window.history.replaceState(window.history.state, "", `#${i.id}`); }}>{i.label}</button>
          ))}
        </div>
      )}
      <div role={items.length > 1 ? "tabpanel" : undefined} aria-label={now.label}>{now.body}</div>
    </>
  );
}
