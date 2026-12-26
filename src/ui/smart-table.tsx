"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/ui/icon";

// A table that works like a sheet (owner, 26 Dec 2026): every column heading opens a menu to sort and to tick which
// values to show (with a search), headings can be dragged left or right, and the order and filters are remembered on this
// device for this table. Optional pickers above it are dropdown fields ("Gender: All"): nothing chosen means everyone.
export type SmartCol<T> = {
  key: string; label: string;
  /** the words used to filter and sort ("" when empty) */
  text: (r: T) => string;
  /** sort by this instead of the words (numbers, dates) */
  sortBy?: (r: T) => number | string;
  cell: (r: T) => React.ReactNode;
  className?: string; head?: boolean; noFilter?: boolean;
};
export type SmartPick<T> = { key: string; label: string; options: { key: string; label: string; test: (r: T) => boolean }[] };

type Saved = { order?: string[]; filters?: Record<string, string[]>; sort?: { key: string; dir: 1 | -1 } | null; picks?: Record<string, string> };
const load = (id: string): Saved => { try { return JSON.parse(localStorage.getItem(`ct-table-${id}`) ?? "{}") as Saved; } catch { return {}; } };

export function SmartTable<T>({ id, rows, cols, rowKey, onOpen, picks = [], tail, className = "" }: {
  id: string; rows: T[]; cols: SmartCol<T>[]; rowKey: (r: T) => string | number;
  onOpen?: (r: T) => void; picks?: SmartPick<T>[]; tail?: (r: T) => React.ReactNode; className?: string;
}) {
  const [order, setOrder] = useState<string[]>(cols.map((c) => c.key));
  const [filters, setFilters] = useState<Record<string, string[]>>({});
  const [sort, setSort] = useState<Saved["sort"]>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const ready = useRef(false);

  // the person's last view of this table
  useEffect(() => {
    const s = load(id), keys = cols.map((c) => c.key);
    if (s.order) setOrder([...s.order.filter((k) => keys.includes(k)), ...keys.filter((k) => !s.order!.includes(k))]);
    if (s.filters) setFilters(s.filters);
    if (s.sort !== undefined) setSort(s.sort);
    if (s.picks) setChosen(s.picks);
    ready.current = true;
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready.current) localStorage.setItem(`ct-table-${id}`, JSON.stringify({ order, filters, sort, picks: chosen })); }, [id, order, filters, sort, chosen]);

  const byKey = new Map(cols.map((c) => [c.key, c]));
  const shown = order.map((k) => byKey.get(k)).filter(Boolean) as SmartCol<T>[];
  const tests = picks.map((p) => p.options.find((o) => o.key === chosen[p.key])?.test).filter(Boolean) as ((r: T) => boolean)[];
  const visible = useMemo(() => {
    let out = rows.filter((r) => tests.every((f) => f(r)) && Object.entries(filters).every(([k, vals]) => {
      const c = byKey.get(k); return !c || !vals.length || vals.includes(c.text(r));
    }));
    if (sort) {
      const c = byKey.get(sort.key);
      if (c) out = [...out].sort((a, b) => {
        const x = c.sortBy ? c.sortBy(a) : c.text(a), y = c.sortBy ? c.sortBy(b) : c.text(b);
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true })) * sort.dir;
      });
    }
    return out;
  }, [rows, filters, sort, chosen]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = tests.length > 0 || !!sort || Object.values(filters).some((v) => v.length);
  const move = (from: string, to: string) => setOrder((o) => { const n = o.filter((k) => k !== from); n.splice(n.indexOf(to), 0, from); return n; });

  return (
    <>
      {(picks.length > 0 || active) && (
        <div className="ct-st-bar">
          {picks.map((p) => <Pick key={p.key} pick={p} value={chosen[p.key] ?? null} onChange={(v) => setChosen((c) => { const n = { ...c }; if (v) n[p.key] = v; else delete n[p.key]; return n; })} />)}
          {active && <button type="button" className="ct-textlink" onClick={() => { setChosen({}); setFilters({}); setSort(null); }}>Clear filters</button>}
        </div>
      )}
      <table className={`kc-stick ct-st w-full text-left ${className}`}>
        <thead>
          <tr>
            {shown.map((c) => {
              const on = (filters[c.key]?.length ?? 0) > 0 || sort?.key === c.key;
              return (
                <th key={c.key} className={`${c.className ?? ""} ct-st-th`} data-on={on ? "" : undefined} data-drop={drag && drag !== c.key ? "" : undefined}
                  draggable onDragStart={(e) => { setDrag(c.key); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDrag(null)}
                  onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (drag && drag !== c.key) move(drag, c.key); setDrag(null); }}>
                  <button type="button" aria-haspopup="dialog" aria-expanded={menu === c.key} onClick={() => setMenu(menu === c.key ? null : c.key)}>
                    {c.label}{sort?.key === c.key ? <span aria-hidden>{sort.dir === 1 ? " ↑" : " ↓"}</span> : null}<Icon name="chevron-down" size={13} />
                  </button>
                  {menu === c.key && <ColMenu col={c} rows={rows} picked={filters[c.key] ?? []} sort={sort?.key === c.key ? sort.dir : 0}
                    onSort={(dir) => { setSort(dir ? { key: c.key, dir } : null); setMenu(null); }}
                    onPick={(vals) => setFilters((f) => ({ ...f, [c.key]: vals }))} onClose={() => setMenu(null)} />}
                </th>
              );
            })}
            {tail && <th className="kc-go"><span className="sr-only">Open</span></th>}
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => (
            <tr key={rowKey(r)} data-row={onOpen ? "" : undefined} onClick={onOpen ? (e) => { if (!(e.target as HTMLElement).closest("a,button,input,select,label") && !window.getSelection()?.toString()) onOpen(r); } : undefined}>
              {shown.map((c) => c.head ? <th key={c.key} scope="row" className={c.className}>{c.cell(r)}</th> : <td key={c.key} className={c.className}>{c.cell(r)}</td>)}
              {tail && <td className="kc-go">{tail(r)}</td>}
            </tr>
          ))}
          {!visible.length && <tr><td colSpan={shown.length + (tail ? 1 : 0)} className="ct-st-none">No rows match these filters</td></tr>}
        </tbody>
      </table>
    </>
  );
}

// one dropdown field: "Gender" with All first; the choice shows in the field
function Pick<T>({ pick, value, onChange }: { pick: SmartPick<T>; value: string | null; onChange: (v: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const on = pick.options.find((o) => o.key === value);
  const set = (v: string | null) => { onChange(v); setOpen(false); };
  return (
    <div ref={box} className="ct-st-pick" data-on={on ? "" : undefined}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <span>{pick.label}</span>{on?.label ?? "All"}<Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <ul role="listbox" aria-label={pick.label}>
          <li role="option" aria-selected={!on}><button type="button" onClick={() => set(null)}>All</button></li>
          {pick.options.map((o) => <li key={o.key} role="option" aria-selected={o.key === value}><button type="button" onClick={() => set(o.key)}>{o.label}</button></li>)}
        </ul>
      )}
    </div>
  );
}

function ColMenu<T>({ col, rows, picked, sort, onSort, onPick, onClose }: {
  col: SmartCol<T>; rows: T[]; picked: string[]; sort: number; onSort: (dir: 1 | -1 | 0) => void; onPick: (vals: string[]) => void; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [find, setFind] = useState("");
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  const counts = new Map<string, number>();
  for (const r of rows) { const v = col.text(r); counts.set(v, (counts.get(v) ?? 0) + 1); }
  const values = [...counts.keys()].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const list = values.filter((v) => (v || "(blank)").toLowerCase().includes(find.toLowerCase()));
  const all = !picked.length;
  const toggle = (v: string) => {
    const cur = all ? values : picked;
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    onPick(next.length === values.length ? [] : next);
  };
  return (
    <div ref={box} className="ct-st-menu" role="dialog" aria-label={`${col.label}: sort and filter`} onClick={(e) => e.stopPropagation()}>
      <button type="button" data-on={sort === 1 ? "" : undefined} onClick={() => onSort(sort === 1 ? 0 : 1)}>Sort A to Z</button>
      <button type="button" data-on={sort === -1 ? "" : undefined} onClick={() => onSort(sort === -1 ? 0 : -1)}>Sort Z to A</button>
      {!col.noFilter && <>
        <input type="search" placeholder="Search" value={find} onChange={(e) => setFind(e.target.value)} aria-label={`Search ${col.label}`} />
        <label className="ct-st-all"><input type="checkbox" checked={all} onChange={() => onPick([])} />Select all</label>
        <ul>
          {list.map((v) => (
            <li key={v}><label><input type="checkbox" checked={all || picked.includes(v)} onChange={() => toggle(v)} /><span>{v || "(blank)"}</span></label></li>
          ))}
        </ul>
      </>}
    </div>
  );
}
