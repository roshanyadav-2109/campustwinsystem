"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { compare, hasRule, isBlank, kindOf, passes, type Kind, type Rule } from "./table-values";
import { words } from "./cell-words";
import "./table-tools.css";

// Every long list can be sorted, filtered and have its columns moved (owner, 27 Dec 2026), without each page being rewritten:
// placed once in the shell, this finds the tables on the page. Headings only get attributes (the marks are CSS), and rows are
// hidden or put in order where they stand, so React keeps owning its own page. The same file is in every product.
// Left alone on purpose: timetables and other grids, statements with a running balance or a total inside, and any table (or a
// parent) marked data-plain. A list with tick boxes or boxes to fill can be sorted but not filtered, so nobody saves a row that is
// out of sight. A list one types in is sorted only when the order of its rows cannot change what is saved (see `safe`).
const LEAST = 2;
const TYPED = "input:not([type=checkbox]):not([type=hidden]), select, textarea";
type View = { sort?: { col: number; dir: 1 | -1 }; rules: Record<number, Rule>; order?: number[] };
type Info = { key: string; labels: string[]; cols: number[]; filter: boolean; typed: boolean };
type Cell = HTMLTableCellElement & { ttCol?: number };
type Row = HTMLTableRowElement & { ttAt?: number };
type Sorted = HTMLTableElement & { ttSorted?: boolean; ttBy?: string };

const live = (el: Element) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"));
const heads = (t: HTMLTableElement) => [...(t.tHead?.rows[0]?.cells ?? [])] as Cell[];
const bodyRows = (t: HTMLTableElement) => [...t.tBodies[0].rows] as Row[];
/** each cell remembers the column it was made in, so a moved column is still the same column */
const colOf = (row: HTMLTableRowElement, col: number) => ([...row.cells] as Cell[]).find((c, i) => (c.ttCol ?? i) === col);

/** each box is saved by a form inside its own row, or carries a name no other box here has: then the rows may stand in any order */
function safe(t: HTMLTableElement): boolean {
  const seen = new Set<string>();
  return [...t.tBodies[0].querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")].every((x) => {
    if (x.form && x.closest("tr")!.contains(x.form)) return true;
    if (x instanceof HTMLInputElement && x.type === "checkbox") return true;
    if (!x.name || seen.has(x.name)) return false;
    seen.add(x.name);
    return true;
  });
}

function look(t: HTMLTableElement): Info | null {
  if (t.tHead?.rows.length !== 1 || t.tBodies.length !== 1 || t.classList.contains("ct-st") || t.closest("[data-plain], [role='dialog'] form") || !live(t)) return null;
  const hs = heads(t), rows = bodyRows(t);
  if (rows.length < LEAST || hs.length < 2 || hs.some((h) => h.colSpan > 1)) return null;
  if (rows.some((r) => r.cells.length !== hs.length || [...r.cells].some((c) => c.colSpan > 1 || c.rowSpan > 1) || !live(r))) return null;
  if (t.tBodies[0].querySelector("[contenteditable=true], [draggable=true]")) return null;
  const typed = !!t.tBodies[0].querySelector(TYPED);
  if (typed && !safe(t)) return null;
  hs.forEach((h, i) => { h.ttCol ??= i; });
  const labels: string[] = [];
  hs.forEach((h) => { labels[h.ttCol!] = words(h); });
  if (labels.filter((l) => /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|^\d{1,2}([:.]\d{2})?$|^(period|p)\s?\d+$/i.test(l)).length > 2) return null;
  if (labels.some((l) => /^(running )?balance$/i.test(l)) && labels.some((l) => /^(debit|dr|credit|cr|paid in|in|out|received|spent)\b/i.test(l))) return null;
  if (rows.some((r) => /^(grand |sub ?)?total\b|^(opening|closing) balance/i.test(words(r.cells[0])))) return null;
  const cols = labels.map((_, i) => i).filter((i) => labels[i] && !hs.find((h) => h.ttCol === i)!.querySelector("a, button, input, select"))
    // a column of buttons or pictures only has nothing to sort by
    .filter((i) => rows.slice(0, 25).some((r) => { const c = colOf(r, i); return !!c && words(c) !== ""; }))
    .filter((i) => !typed || !rows.some((r) => colOf(r, i)?.querySelector(TYPED)));
  if (!cols.length) return null;
  return { key: `tt:${location.pathname}:${labels.join("|")}`, labels, cols, typed, filter: !typed && !t.tBodies[0].querySelector("input[type=checkbox]") };
}

const read = (key: string): View => { try { return { rules: {}, ...(JSON.parse(sessionStorage.getItem(key) ?? "{}") as Partial<View>) }; } catch { return { rules: {} }; } };
const store = (key: string, v: View) => { try { sessionStorage.setItem(key, JSON.stringify(v)); } catch { /* private window */ } };
const set = (el: Element, name: string, value: string | null) => { if (value === null) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== value) el.setAttribute(name, value); };

export function TableTools() {
  const [menu, setMenu] = useState<{ table: HTMLTableElement; col: number } | null>(null);
  const [, redraw] = useState(0);
  const known = useRef(new Map<HTMLTableElement, Info>());
  const bars = useRef(new Map<HTMLTableElement, HTMLElement>());
  const watcher = useRef<MutationObserver | null>(null);
  const busy = useRef(false);

  const apply = useCallback((t: HTMLTableElement, info: Info) => {
    const v = read(info.key), rows = bodyRows(t), n = info.labels.length;
    // columns
    for (const r of [t.tHead!.rows[0], ...rows]) ([...r.cells] as Cell[]).forEach((c, i) => { c.ttCol ??= i; });
    const order = v.order?.length === n ? v.order : info.labels.map((_, i) => i);
    for (const r of [t.tHead!.rows[0], ...rows, ...(t.tFoot && [...t.tFoot.rows].every((f) => f.cells.length === n) ? t.tFoot.rows : [])] as HTMLTableRowElement[]) {
      ([...r.cells] as Cell[]).forEach((c, i) => { c.ttCol ??= i; });
      if (([...r.cells] as Cell[]).some((c, i) => c.ttCol !== order[i])) r.append(...order.map((k) => colOf(r, k)!));
    }
    // rows
    // the page's own order, noted while we have not sorted it: a page that puts its list in a new order itself keeps that order
    const mine = (t as Sorted).ttSorted;
    rows.forEach((r, i) => { if (mine) r.ttAt ??= i; else r.ttAt = i; });
    const need = [...new Set([...Object.keys(v.rules).map(Number), ...(v.sort ? [v.sort.col] : [])])];
    const text = new Map(need.map((c) => [c, new Map(rows.map((r) => { const x = colOf(r, c); return [r, x ? words(x) : ""] as const; }))]));
    const kinds = new Map(need.map((c) => [c, kindOf([...text.get(c)!.values()])]));
    // a filter left from other data that fits nothing here is dropped, instead of showing an empty page
    let changed = false;
    for (const [c, rule] of Object.entries(v.rules)) if (rule.values?.length && ![...text.get(+c)!.values()].some((x) => rule.values!.includes(x))) { delete v.rules[+c]; changed = true; }
    if (changed) store(info.key, v);
    const active = info.filter ? Object.entries(v.rules).filter(([, r]) => hasRule(r)) : [];
    let shown = 0;
    for (const r of rows) {
      const ok = active.every(([c, rule]) => passes(text.get(+c)!.get(r)!, rule, kinds.get(+c)!));
      set(r, "data-tt-off", ok ? null : ""); if (ok) shown++;
    }
    // where one types, the rows are put in order once, when asked: a row never jumps away while it is being filled or saved
    const by = v.sort ? `${v.sort.col}:${v.sort.dir}` : "", keep = info.typed && !!mine && (t as Sorted).ttBy === by;
    (t as Sorted).ttBy = by;
    const want = keep ? rows : v.sort
      ? [...rows].sort((a, b) => compare(text.get(v.sort!.col)!.get(a)!, text.get(v.sort!.col)!.get(b)!, kinds.get(v.sort!.col)!, v.sort!.dir) || a.ttAt! - b.ttAt!)
      : mine ? [...rows].sort((a, b) => a.ttAt! - b.ttAt!) : rows;
    (t as Sorted).ttSorted = !!v.sort;
    if (want.some((r, i) => r !== rows[i])) t.tBodies[0].append(...want);
    // a total under the list is for all rows, so it is not shown for some of them
    if (t.tFoot) set(t.tFoot, "data-tt-off", active.length ? "" : null);
    for (const h of heads(t)) {
      const c = h.ttCol!, can = info.cols.includes(c), sorted = v.sort?.col === c;
      set(h, "data-tt", can ? (n <= 7 ? "dots" : "") : null);
      set(h, "data-tt-on", can && sorted ? (v.sort!.dir === 1 ? "up" : "down") : can && active.some(([k]) => +k === c) ? "" : null);
      set(h, "aria-sort", sorted ? (v.sort!.dir === 1 ? "ascending" : "descending") : null);
      if (can) { set(h, "tabindex", "0"); set(h, "aria-haspopup", "dialog"); }
    }
    let bar = bars.current.get(t);
    if (active.length || v.sort) {
      if (!bar) {
        bar = document.createElement("div"); bar.className = "tt-bar"; bar.setAttribute("role", "status");
        const b = document.createElement("button"); b.type = "button";
        b.onclick = () => { store(info.key, { rules: {}, order: read(info.key).order }); run(t); };
        bar.append(document.createElement("span"), b); bars.current.set(t, bar);
      }
      if (bar.nextElementSibling !== t) t.before(bar);
      const say = active.length ? (shown ? `${shown}/${rows.length} shown` : "No rows match") : "";
      if (bar.firstElementChild!.textContent !== say) bar.firstElementChild!.textContent = say;
      const act = active.length ? "Clear filters" : "Clear sorting";
      if (bar.lastElementChild!.textContent !== act) bar.lastElementChild!.textContent = act;
    } else if (bar) { bar.remove(); bars.current.delete(t); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** our own changes to the page must not wake the watcher */
  const run = useCallback((only?: HTMLTableElement) => {
    if (busy.current) return;
    const w = watcher.current;
    const seen = only ? [only] : [...document.querySelectorAll<HTMLTableElement>("main table")];
    for (const t of seen) {
      const info = look(t);
      if (info) { known.current.set(t, info); apply(t, info); }
      else if (known.current.has(t)) {
        // the list became short or changed its shape: give it back untouched
        known.current.delete(t);
        t.querySelectorAll("[data-tt-off]").forEach((r) => r.removeAttribute("data-tt-off"));
        heads(t).forEach((h) => { for (const a of ["data-tt", "data-tt-on", "aria-sort", "tabindex", "aria-haspopup"]) h.removeAttribute(a); });
      }
    }
    for (const t of known.current.keys()) if (!t.isConnected) known.current.delete(t);
    for (const [t, b] of bars.current) if (!t.isConnected || !known.current.has(t)) { b.remove(); bars.current.delete(t); }
    w?.takeRecords();
    redraw((x) => x + 1);
  }, [apply]);

  useEffect(() => {
    let timer = 0;
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(() => run(), 120); };
    const w = new MutationObserver(soon);
    watcher.current = w;
    w.observe(document.body, { childList: true, characterData: true, subtree: true });
    soon();

    const headOf = (e: Event) => {
      const h = (e.target as HTMLElement).closest?.("th[data-tt]") as Cell | null, t = h?.closest("table");
      return h && t && known.current.has(t) ? { h, t, info: known.current.get(t)! } : null;
    };
    let dragged = false;
    const click = (e: MouseEvent) => {
      const x = headOf(e); if (!x) return;
      if (dragged) { dragged = false; return; }
      setMenu((m) => m && m.table === x.t && m.col === x.h.ttCol ? null : { table: x.t, col: x.h.ttCol! });
    };
    const key = (e: KeyboardEvent) => { const x = headOf(e); if (x && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setMenu({ table: x.t, col: x.h.ttCol! }); } };
    // hold a heading and move it: the whole column follows, the place it will take opens up
    const down = (e: PointerEvent) => {
      dragged = false;
      const x = headOf(e); if (!x || e.button !== 0 || e.pointerType === "touch" || busy.current) return;
      const { t, info } = x, hs = heads(t), from = hs.indexOf(x.h), box = hs.map((h) => h.getBoundingClientRect());
      const rows = [t.tHead!.rows[0], ...bodyRows(t).filter((r) => !r.hasAttribute("data-tt-off"))];
      let to = from, on = false;
      const slide = (i: number, px: number) => { for (const r of rows) r.cells[i].style.transform = px ? `translateX(${px}px)` : ""; };
      const move = (ev: PointerEvent) => {
        const d = ev.clientX - e.clientX;
        if (!on) {
          if (Math.abs(d) < 6) return;
          on = dragged = true; busy.current = true; setMenu(null); t.setAttribute("data-tt-moving", "");
          for (const r of rows) [...r.cells].forEach((c, i) => { if (i === from) c.setAttribute("data-tt-lift", ""); else (c as HTMLElement).style.transition = "transform 200ms cubic-bezier(.2,.8,.2,1)"; });
        }
        ev.preventDefault();
        const dx = Math.max(box[0].left - box[from].left, Math.min(box[box.length - 1].right - box[from].right, d));
        slide(from, dx);
        const l = box[from].left + dx, r = box[from].right + dx;
        let next = from;
        for (let i = 0; i < box.length; i++) { const mid = (box[i].left + box[i].right) / 2; if (i > from && r > mid) next = i; if (i < from && l < mid) { next = i; break; } }
        if (next !== to) { to = next; for (let i = 0; i < box.length; i++) if (i !== from) slide(i, i > from && i <= to ? -box[from].width : i < from && i >= to ? box[from].width : 0); }
      };
      const end = (keep: boolean) => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", off); window.removeEventListener("keydown", esc);
        if (!on) return;
        for (const r of rows) for (const c of r.cells) { c.style.transform = ""; c.style.transition = ""; c.removeAttribute("data-tt-lift"); }
        t.removeAttribute("data-tt-moving"); busy.current = false;
        if (keep && to !== from) { const order = hs.map((h) => h.ttCol!), [c] = order.splice(from, 1); order.splice(to, 0, c); store(info.key, { ...read(info.key), order }); }
        run(t);
        window.setTimeout(() => { dragged = false; }, 0);
      };
      const up = () => end(true), off = () => end(false), esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") end(false); };
      window.addEventListener("pointermove", move, { passive: false }); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", off); window.addEventListener("keydown", esc);
    };
    document.addEventListener("click", click); document.addEventListener("keydown", key); document.addEventListener("pointerdown", down);
    return () => { window.clearTimeout(timer); w.disconnect(); document.removeEventListener("click", click); document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", down); };
  }, [run]);

  const info = menu && menu.table.isConnected ? known.current.get(menu.table) : undefined;
  if (!menu || !info) return null;
  return createPortal(<Menu key={`${info.key}${menu.col}`} table={menu.table} col={menu.col} info={info} onClose={() => setMenu(null)}
    onChange={(v) => { store(info.key, v); run(menu.table); }} />, document.body);
}

const SORT: Record<Kind, [string, string]> = { text: ["Sort A to Z", "Sort Z to A"], number: ["Lowest first", "Highest first"], date: ["Oldest first", "Newest first"] };

function Menu({ table, col, info, onChange, onClose }: { table: HTMLTableElement; col: number; info: Info; onChange: (v: View) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [find, setFind] = useState("");
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const view = read(info.key), rule = view.rules[col] ?? {};
  const cells = bodyRows(table).map((r) => { const c = colOf(r, col); return c ? words(c) : ""; });
  const kind = kindOf(cells);
  const head = () => heads(table).find((h) => h.ttCol === col);

  useEffect(() => {
    const place = () => {
      const r = head()?.getBoundingClientRect(); if (!r) return onClose();
      const h = box.current?.offsetHeight ?? 360;
      setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 260)), top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - h - 8)) });
    };
    place();
    const away = (e: PointerEvent) => { const n = e.target as Node; if (!box.current?.contains(n) && !head()?.contains(n)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { onClose(); head()?.focus(); } };
    const scroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) place(); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    window.addEventListener("scroll", scroll, true); window.addEventListener("resize", place);
    box.current?.querySelector("button")?.focus({ preventScroll: true });
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", scroll, true); window.removeEventListener("resize", place); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const sort = view.sort?.col === col ? view.sort.dir : 0;
  const sortBy = (dir: 1 | -1) => { onChange({ ...view, sort: sort === dir ? undefined : { col, dir } }); onClose(); };
  const put = (r: Rule) => { const rules = { ...view.rules, [col]: r }; if (!hasRule(r)) delete rules[col]; onChange({ ...view, rules }); };
  const values = [...new Set(cells)].sort((a, b) => compare(a, b, kind, 1));
  const list = values.filter((v) => (isBlank(v) ? "(blank)" : v).toLowerCase().includes(find.trim().toLowerCase()));
  const picked = rule.values ?? [], all = !picked.length;
  const tick = (v: string) => {
    const cur = all ? values : picked, next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    put({ ...rule, values: next.length === values.length ? undefined : next });
  };
  // the list came in pages, so what is chosen here only looks through this one
  const paged = !!table.closest("main")?.querySelector("a[href*='page='], a[href*='cursor='], a[href*='before='], a[href*='after='], a[href*='offset=']");
  // a list that ends exactly at a round number is most likely cut there
  const cut = [50, 100, 150, 200, 250, 300, 500, 1000, 2000].includes(cells.length);
  const range = info.filter && kind !== "text" && values.length > 4;
  return (
    <div ref={box} className="tt-menu" role="dialog" aria-label={`${info.labels[col]}: sort and filter`} style={at ? { left: at.left, top: at.top } : { visibility: "hidden", left: 0, top: 0 }}>
      {(paged || cut) && <p>{paged ? "Works on this page only" : `Works on these ${cells.length} rows only`}</p>}
      <button type="button" data-on={sort === 1 ? "" : undefined} onClick={() => sortBy(1)}>{SORT[kind][0]}</button>
      <button type="button" data-on={sort === -1 ? "" : undefined} onClick={() => sortBy(-1)}>{SORT[kind][1]}</button>
      {range && (
        <div className="tt-range">
          <label>From<input type={kind === "date" ? "date" : "number"} value={rule.from ?? ""} onChange={(e) => put({ ...rule, from: e.target.value })} /></label>
          <label>To<input type={kind === "date" ? "date" : "number"} value={rule.to ?? ""} onChange={(e) => put({ ...rule, to: e.target.value })} /></label>
        </div>
      )}
      {info.filter && values.length > 1 && <>
        {values.length > 8 && <input type="search" placeholder="Search" aria-label={`Search ${info.labels[col]}`} value={find} onChange={(e) => setFind(e.target.value)} />}
        <label className="tt-all"><input type="checkbox" checked={all} onChange={() => put({ ...rule, values: undefined })} />Select all</label>
        <ul>
          {list.slice(0, 200).map((v) => (
            <li key={v}><label><input type="checkbox" checked={all || picked.includes(v)} onChange={() => tick(v)} /><span>{isBlank(v) ? "(blank)" : v}</span></label></li>
          ))}
        </ul>
        {list.length > 200 && <p>Search to see more</p>}
      </>}
    </div>
  );
}
