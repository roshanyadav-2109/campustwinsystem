"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/ui/icon";

// Spreadsheet-style control over a table (owner, 26 Dec 2026): click a column heading for a menu (sort, a search and a
// tick list of that column's values, like Google Sheets); drag a heading left or right to move the column. Each person's
// column order, sort and filters are kept in this browser for that table.
export type ColDef<R> = {
  key: string;
  label: string;
  /** what the column sorts and filters by */
  value: (r: R) => string | number | null | undefined;
  /** what the cell shows; the plain value when left out */
  cell?: (r: R) => React.ReactNode;
  /** how a value reads in the filter list (e.g. a date as "19 Aug 2020"); the value itself when left out */
  word?: (v: string | number) => string;
  className?: string;
  /** a row's own heading cell (the person's name) */
  rowHead?: boolean;
  /** no menu (an action column) */
  plain?: boolean;
};
type Saved = { order?: string[]; sort?: { key: string; dir: 1 | -1 } | null; filters?: Record<string, string[]> };

const norm = (v: string | number | null | undefined) => (v == null || v === "" ? "" : String(v));

export function useTableTools<R>(id: string, cols: ColDef<R>[], rows: R[]) {
  const [state, setState] = useState<Saved>({});
  const loaded = useRef(false);
  useEffect(() => {
    try { const raw = localStorage.getItem(`ctt-${id}`); if (raw) setState(JSON.parse(raw) as Saved); } catch { /* nothing kept */ }
    loaded.current = true;
  }, [id]);
  useEffect(() => { if (loaded.current) try { localStorage.setItem(`ctt-${id}`, JSON.stringify(state)); } catch { /* full or blocked */ } }, [id, state]);

  const byKey = useMemo(() => new Map(cols.map((c) => [c.key, c])), [cols]);
  const ordered = useMemo(() => {
    const keep = (state.order ?? []).filter((k) => byKey.has(k));
    return [...keep, ...cols.map((c) => c.key).filter((k) => !keep.includes(k))].map((k) => byKey.get(k)!);
  }, [state.order, cols, byKey]);

  const shown = useMemo(() => {
    const f = state.filters ?? {};
    let out = rows.filter((r) => Object.entries(f).every(([k, vals]) => { const c = byKey.get(k); return !c || !vals.length || vals.includes(norm(c.value(r))); }));
    const s = state.sort; const sc = s && byKey.get(s.key);
    if (s && sc) {
      out = [...out].sort((a, b) => {
        const x = sc.value(a), y = sc.value(b);
        if (x == null || x === "") return 1; if (y == null || y === "") return -1;
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true })) * s.dir;
      });
    }
    return out;
  }, [rows, state.filters, state.sort, byKey]);

  const active = !!state.sort || Object.values(state.filters ?? {}).some((v) => v.length > 0) || !!state.order?.length;
  return {
    cols: ordered, rows: shown, total: rows.length, active,
    sort: state.sort ?? null,
    filterOf: (k: string) => state.filters?.[k] ?? [],
    setSort: (key: string, dir: 1 | -1 | null) => setState((p) => ({ ...p, sort: dir ? { key, dir } : null })),
    setFilter: (key: string, vals: string[]) => setState((p) => ({ ...p, filters: { ...p.filters, [key]: vals } })),
    move: (from: string, to: string) => setState((p) => {
      const keys = ordered.map((c) => c.key); const i = keys.indexOf(from), j = keys.indexOf(to);
      if (i < 0 || j < 0 || i === j) return p;
      keys.splice(j, 0, keys.splice(i, 1)[0]); return { ...p, order: keys };
    }),
    clear: () => setState({}),
    valuesOf: (c: ColDef<R>) => {
      const m = new Map<string, number>();
      for (const r of rows) { const v = norm(c.value(r)); m.set(v, (m.get(v) ?? 0) + 1); }
      return [...m].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "en", { numeric: true })));
    },
  };
}
export type TableTools<R> = ReturnType<typeof useTableTools<R>>;

/** A column heading with its menu; drag it onto another heading to move the column. */
export function ColHead<R>({ col, tools }: { col: ColDef<R>; tools: TableTools<R> }) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const box = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  if (col.plain) return <th className={col.className}>{col.label ? col.label : <span className="sr-only">Open</span>}</th>;
  const picked = tools.filterOf(col.key);
  const values = open ? tools.valuesOf(col) : [];
  const seen = values.filter(([v]) => !find || (v ? (col.word ? col.word(v) : v) : "Blank").toLowerCase().includes(find.toLowerCase()));
  const sorted = tools.sort?.key === col.key ? tools.sort.dir : 0;
  const toggle = (v: string) => tools.setFilter(col.key, picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]);
  return (
    <th ref={box} className={`ct-colhead ${col.className ?? ""}`} data-on={picked.length > 0 || sorted ? "" : undefined}
      draggable onDragStart={(e) => { e.dataTransfer.setData("text/ct-col", col.key); e.dataTransfer.effectAllowed = "move"; }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/ct-col")) { e.preventDefault(); e.currentTarget.dataset.drop = ""; } }}
      onDragLeave={(e) => { delete e.currentTarget.dataset.drop; }}
      onDrop={(e) => { e.preventDefault(); delete e.currentTarget.dataset.drop; const from = e.dataTransfer.getData("text/ct-col"); if (from) tools.move(from, col.key); }}>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setFind(""); setOpen((o) => !o); }}>
        {col.label}
        {sorted !== 0 && <Icon name="chevron-down" size={13} className={sorted === 1 ? "rotate-180" : ""} />}
        {picked.length > 0 && <i aria-label="Filtered" />}
      </button>
      {open && (
        <div className="ct-colmenu" role="dialog" aria-label={`${col.label} options`}>
          <button type="button" onClick={() => { tools.setSort(col.key, sorted === 1 ? null : 1); setOpen(false); }} data-on={sorted === 1 || undefined}>Sort A to Z</button>
          <button type="button" onClick={() => { tools.setSort(col.key, sorted === -1 ? null : -1); setOpen(false); }} data-on={sorted === -1 || undefined}>Sort Z to A</button>
          <input type="search" placeholder="Search" value={find} onChange={(e) => setFind(e.target.value)} aria-label={`Search ${col.label}`} />
          <ul>
            {seen.map(([v, n]) => (
              <li key={v || "_blank"}>
                <label><input type="checkbox" checked={picked.includes(v)} onChange={() => toggle(v)} /><span>{v ? (col.word ? col.word(v) : v) : "Blank"}</span><small>{n}</small></label>
              </li>
            ))}
            {!seen.length && <li className="ct-colmenu-none">Nothing matches</li>}
          </ul>
          {picked.length > 0 && <button type="button" className="ct-colmenu-clear" onClick={() => tools.setFilter(col.key, [])}>Clear filter</button>}
        </div>
      )}
    </th>
  );
}

/** "Showing 6 of 15" and a way back to the plain table, shown only while something is filtered, sorted or moved. */
export function TableToolsBar<R>({ tools }: { tools: TableTools<R> }) {
  if (!tools.active) return null;
  return (
    <p className="ct-ttbar">
      <span>Showing {tools.rows.length} of {tools.total}</span>
      <button type="button" className="ct-textlink" onClick={tools.clear}>Clear all</button>
    </p>
  );
}
