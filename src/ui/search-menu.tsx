"use client";
// One list under every search box that suggests things: the top bar and the student pickers look and work the same.
// Groups with a small label, rows with an icon tile and a one-line hint, arrow keys, Enter and Escape, and the same
// "nothing found" state. The box keeps the focus; rows are pressed with the mouse or chosen with the keyboard.
import "@/ui/search-menu.css";
import { useEffect, useId, useRef, useState } from "react";
import { Icon, type IconName } from "@/ui/icon";
import { marks } from "@/lib/search/match";
import { Face } from "./parts";

export type MenuTone = "do" | "go" | "student" | "staff" | "class" | "notice" | "plain";
export type MenuRow = { id: string; title: string; /** a student: their picture instead of the icon tile */ face?: { photo?: string | null; gender?: string | null }; hint?: string; icon?: IconName; tone?: MenuTone; disabled?: boolean; onPick?: () => void };
export type MenuGroup = { key: string; label?: string; rows: MenuRow[]; action?: { label: string; onClick: () => void } };

export const rowsOf = (groups: MenuGroup[]) => groups.flatMap((g) => g.rows).filter((r) => !r.disabled);

/** Arrow keys move, Enter picks the highlighted row, Escape closes. Returns true when it used the key. */
export function menuKey(e: React.KeyboardEvent, rows: MenuRow[], active: number, setActive: (n: number) => void, close: () => void): boolean {
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return true; }
  if (e.key === "ArrowDown") { e.preventDefault(); setActive(rows.length ? (active + 1) % rows.length : -1); return true; }
  if (e.key === "ArrowUp") { e.preventDefault(); setActive(rows.length ? (active <= 0 ? rows.length - 1 : active - 1) : -1); return true; }
  if (e.key === "Enter" && rows[active]) { e.preventDefault(); rows[active].onPick?.(); return true; }
  return false;
}

export function SearchMenu({ id, groups, query, active, setActive, loading, empty }: {
  id: string; groups: MenuGroup[]; query: string; active: number; setActive: (n: number) => void;
  /** A quiet line while the server is still looking. */ loading?: string | null;
  /** Shown when there are no rows and nothing is loading. */ empty?: React.ReactNode;
}) {
  const rows = rowsOf(groups);
  const current = rows[active]?.id;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [current]);
  return (
    <div ref={box} id={id} role="listbox" aria-label="Search results" className="sm-list" onMouseDown={(e) => e.preventDefault()}>
      {groups.filter((g) => g.rows.length).map((g) => (
        <div key={g.key} role="group" aria-label={g.label}>
          {(g.label || g.action) && <div className="sm-head"><span>{g.label}</span>{g.action && <button type="button" tabIndex={-1} onClick={g.action.onClick}>{g.action.label}</button>}</div>}
          {g.rows.map((r) => {
            const on = r.id === current;
            return (
              <button key={r.id} id={`${id}-${r.id}`} type="button" role="option" aria-selected={on} disabled={r.disabled} tabIndex={-1} className="sm-row"
                onMouseMove={() => { if (!on && !r.disabled) setActive(rows.findIndex((x) => x.id === r.id)); }} onClick={() => r.onPick?.()}>
                {r.face ? <Face name={r.title} photo={r.face.photo} gender={r.face.gender} size={32} still /> : r.icon && <span className="sm-tile" data-tone={r.tone ?? "plain"}><Icon name={r.icon} size={17} /></span>}
                <span className="sm-text">
                  <span className="sm-title">{marks(r.title, query).map((m, i) => (m.hit ? <b key={i}>{m.text}</b> : m.text))}</span>
                  {r.hint && <span className="sm-hint">{r.hint}</span>}
                </span>
                {on && <kbd className="sm-key" aria-hidden>Enter</kbd>}
              </button>
            );
          })}
        </div>
      ))}
      {loading && <div className="sm-line" role="status">{loading}</div>}
      {!loading && !groups.some((g) => g.rows.length) && empty}
    </div>
  );
}

export function NoMatch({ q, suggestions = [], onSuggest, onAll, title }: { q: string; suggestions?: string[]; onSuggest?: (s: string) => void; onAll?: () => void; title?: string }) {
  return (
    <div className="sm-empty">
      <p>{title ?? `No match for '${q}'`}</p>
      {suggestions.length > 0 && <div><span>Try:</span>{suggestions.map((s) => <button key={s} type="button" tabIndex={-1} onClick={() => onSuggest?.(s)}>{s}</button>)}</div>}
      {onAll && <button type="button" tabIndex={-1} className="sm-all" onClick={onAll}>See all results</button>}
    </div>
  );
}

/** A text box that suggests people or things as you type. The parent does the looking; this draws the list. */
export function PickerSearch({ value, onChange, rows, loading, empty = "No student found", className = "ct-input w-full", inputClassName, label, ...input }: {
  value: string; onChange: (v: string) => void; rows: MenuRow[];
  /** Still looking on the server. */ loading?: boolean; empty?: string; label?: string; inputClassName?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ q: "", n: 0 });
  const active = at.q === value ? at.n : 0;
  const setActive = (n: number) => setAt({ q: value, n });
  const show = open && value.trim().length >= 2;
  const picked = rows.map((r) => ({ ...r, onPick: () => { setOpen(false); r.onPick?.(); } }));
  return (
    <div className="relative">
      <input {...input} className={inputClassName ? `${className} ${inputClassName}` : className} value={value} autoComplete="off" aria-label={label} role="combobox" aria-expanded={show} aria-controls={id} aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (show) menuKey(e, rowsOf([{ key: "p", rows: picked }]), active, setActive, () => setOpen(false)); }} />
      {show && (
        <div className="sm-panel sm-drop" style={{ maxHeight: 300, minWidth: "min(280px, 90vw)" }}>
          <SearchMenu id={id} groups={[{ key: "p", rows: picked }]} query={value} active={active} setActive={setActive}
            loading={loading ? "Looking" : null} empty={<div className="sm-empty" style={{ padding: "20px 12px" }}><p>{empty}</p></div>} />
        </div>
      )}
    </div>
  );
}
