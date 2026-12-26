"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/ui/icon";
import { useColumnDrag } from "@/ui/column-drag";

// A table that works like a sheet (owner, 26 Dec 2026): every column heading opens a menu to sort and to tick which
// values to show (with a search), headings can be dragged left or right, and the order and filters are remembered on this
// device for this table. Optional tick boxes above it narrow the rows (Boys, Girls; Present, Absent): nothing ticked means everyone.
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

type Saved = { order?: string[]; filters?: Record<string, string[]>; sort?: { key: string; dir: 1 | -1 } | null; ticks?: Record<string, string[]> };
const load = (id: string): Saved => { try { return JSON.parse(localStorage.getItem(`ct-table-${id}`) ?? "{}") as Saved; } catch { return {}; } };

export function SmartTable<T>({ id, rows, cols, rowKey, onOpen, picks = [], tail, className = "" }: {
  id: string; rows: T[]; cols: SmartCol<T>[]; rowKey: (r: T) => string | number;
  onOpen?: (r: T) => void; picks?: SmartPick<T>[]; tail?: (r: T) => React.ReactNode; className?: string;
}) {
  const [order, setOrder] = useState<string[]>(cols.map((c) => c.key));
  const [filters, setFilters] = useState<Record<string, string[]>>({});
  const [sort, setSort] = useState<Saved["sort"]>(null);
  const [chosen, setChosen] = useState<Record<string, string[]>>({});
  const [menu, setMenu] = useState<string | null>(null);
  const ready = useRef(false);

  // the person's last view of this table
  useEffect(() => {
    const s = load(id), keys = cols.map((c) => c.key);
    if (s.order) setOrder([...s.order.filter((k) => keys.includes(k)), ...keys.filter((k) => !s.order!.includes(k))]);
    if (s.filters) setFilters(s.filters);
    if (s.sort !== undefined) setSort(s.sort);
    if (s.ticks) setChosen(s.ticks);
    ready.current = true;
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready.current) localStorage.setItem(`ct-table-${id}`, JSON.stringify({ order, filters, sort, ticks: chosen })); }, [id, order, filters, sort, chosen]);

  const byKey = new Map(cols.map((c) => [c.key, c]));
  const shown = order.map((k) => byKey.get(k)).filter(Boolean) as SmartCol<T>[];
  // within one group any tick will do; the groups together must all agree
  const tests = picks.map((p) => p.options.filter((o) => chosen[p.key]?.includes(o.key))).filter((g) => g.length);
  const visible = useMemo(() => {
    let out = rows.filter((r) => tests.every((g) => g.some((o) => o.test(r))) && Object.entries(filters).every(([k, vals]) => {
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
  // a move is between two shown columns; one that is not on the page today keeps its place at the end
  const move = (from: number, to: number) => { const keys = shown.map((c) => c.key), [k] = keys.splice(from, 1); keys.splice(to, 0, k); setOrder((o) => [...keys, ...o.filter((x) => !byKey.has(x))]); };
  const drag = useColumnDrag(shown.length, move);

  return (
    <>
      {(picks.length > 0 || active) && (
        <div className="ct-st-bar">
          {picks.map((p) => (
            <fieldset key={p.key} className="ct-st-ticks">
              <legend className="sr-only">{p.label}</legend>
              {p.options.map((o) => (
                <label key={o.key}><input type="checkbox" checked={chosen[p.key]?.includes(o.key) ?? false}
                  onChange={(e) => { const add = e.target.checked; setChosen((c) => ({ ...c, [p.key]: add ? [...(c[p.key] ?? []), o.key] : (c[p.key] ?? []).filter((k) => k !== o.key) })); }} />{o.label}</label>
              ))}
            </fieldset>
          ))}
          {active && <button type="button" className="ct-textlink" onClick={() => { setChosen({}); setFilters({}); setSort(null); }}>Clear filters</button>}
        </div>
      )}
      <table ref={drag.table} className={`kc-stick ct-st w-full text-left ${className}`}>
        <thead>
          <tr>
            {shown.map((c, i) => {
              const on = (filters[c.key]?.length ?? 0) > 0 || sort?.key === c.key;
              return (
                <th key={c.key} className={`${c.className ?? ""} ct-st-th`} data-on={on ? "" : undefined}
                  onPointerDown={(e) => drag.start(e, i)}>
                  <span className="ct-st-grip" title="Drag to move this column" aria-hidden>
                    <svg width="8" height="14" viewBox="0 0 8 14" fill="currentColor"><circle cx="1.6" cy="2" r="1.3" /><circle cx="6.4" cy="2" r="1.3" /><circle cx="1.6" cy="7" r="1.3" /><circle cx="6.4" cy="7" r="1.3" /><circle cx="1.6" cy="12" r="1.3" /><circle cx="6.4" cy="12" r="1.3" /></svg>
                  </span>
                  <button type="button" aria-haspopup="dialog" aria-expanded={menu === c.key} onClick={() => { if (!drag.wasDrag()) setMenu(menu === c.key ? null : c.key); }}>
                    {c.label}{sort?.key === c.key ? <span aria-hidden>{sort.dir === 1 ? " ↑" : " ↓"}</span> : null}<Icon name="chevron-down" size={13} />
                  </button>
                  {menu === c.key && <ColMenu col={c} rows={rows} picked={filters[c.key] ?? []} sort={sort?.key === c.key ? sort.dir : 0}
                    onSort={(dir) => { setSort(dir ? { key: c.key, dir } : null); setMenu(null); }}
                    onPick={(vals) => setFilters((f) => ({ ...f, [c.key]: vals }))} onClose={() => setMenu(null)}
                    onLeft={i > 0 ? () => { move(i, i - 1); setMenu(null); } : undefined} onRight={i < shown.length - 1 ? () => { move(i, i + 1); setMenu(null); } : undefined} />}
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

function ColMenu<T>({ col, rows, picked, sort, onSort, onPick, onClose, onLeft, onRight }: {
  col: SmartCol<T>; rows: T[]; picked: string[]; sort: number; onSort: (dir: 1 | -1 | 0) => void; onPick: (vals: string[]) => void; onClose: () => void; onLeft?: () => void; onRight?: () => void;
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
      {onLeft && <button type="button" onClick={onLeft}>Move left</button>}
      {onRight && <button type="button" onClick={onRight}>Move right</button>}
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
