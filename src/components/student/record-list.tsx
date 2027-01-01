"use client";
// The student's (and parent's) list page: filters, one table with headings, and the details of a row in the side panel.
// On phones the same rows are a list of blocks and the panel fills the screen. The page gives plain content; nothing here loads
// or changes data. PanelButton is the page's main button when its form opens in the same side panel.
import { BlockInside, type PhoneBlock } from "@/phone/block";
import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState, tellsMore, type ArtName } from "@/components/ui/empty";
import { Btn, Filter, FilterBar, Input, type BtnKind } from "@/ui/parts";
import { FactsRow, FactsTable, Icon, OpenButton, SidePanel, type IconName } from "@/ui/kit";

const Close = createContext<() => void>(() => {});
/** Closes the side panel this piece stands in. */
export const useClosePanel = () => useContext(Close);

// only one side panel is open at a time: the one that opens last closes the others
/** For a page that keeps a panel of its own beside the table. */
export function usePanelOpen<T>(first: T | null) {
  const me = useId();
  const [open, setOpen] = useState<T | null>(first);
  useEffect(() => {
    const other = (e: Event) => { if ((e as CustomEvent<string>).detail !== me) setOpen(null); };
    window.addEventListener("ct-panel-open", other);
    return () => window.removeEventListener("ct-panel-open", other);
  }, [me]);
  const show = useCallback((v: T | null) => {
    if (v !== null) window.dispatchEvent(new CustomEvent("ct-panel-open", { detail: me }));
    setOpen(v);
  }, [me]);
  return [open, show] as const;
}

/** A button that opens the side panel, for the page's main step or a side job. startOpen: a link led straight to it. */
export function PanelButton({ label, title, icon, kind = "primary", size, startOpen, children }: {
  label: string; title?: string; icon?: IconName; kind?: BtnKind; size?: 28 | 32; startOpen?: boolean; children: React.ReactNode;
}) {
  const [open, show] = usePanelOpen<true>(startOpen ? true : null);
  const close = useCallback(() => show(null), [show]);
  return (
    <>
      <Btn kind={kind} icon={icon} size={size} aria-expanded={!!open} onClick={() => show(open ? null : true)}>{label}</Btn>
      <SidePanel open={!!open} onClose={close} title={title ?? label}><Close.Provider value={close}>{children}</Close.Provider></SidePanel>
    </>
  );
}

/** The facts in a side panel. Empty values drop out. */
export function Facts({ facts }: { facts: [label: string, value: React.ReactNode][] }) {
  return <FactsTable facts={facts} className="text-left max-lg:[&_td]:py-2 max-lg:[&_th]:py-2 max-lg:[&_th]:pr-3 max-lg:[&_th]:align-top max-lg:[&_th]:font-normal" />;
}

const WIDE = ["", "lg:max-w-[340px]", "lg:max-w-[700px]"];
/** The shared facts under a title, in blocks only as wide as so few need: two facts do not stretch over the whole page. */
export function FactBlocks({ facts }: { facts: [label: string, value: React.ReactNode][] }) {
  const shown = facts.filter(([, v]) => v != null && v !== "" && v !== false);
  return <FactsRow facts={shown} className={WIDE[shown.length] ?? ""} />;
}

/** Nothing here: one plain thing, small. */
export function None({ art, title, children }: { art?: ArtName; title?: string; children: React.ReactNode }) {
  if (art) return tellsMore(art) ? <EmptyState size={150} art={art} title={title ?? children} hint={title ? children : undefined} /> : <EmptyState size={150} art={art} title={children || title} />;
  return <p className="text-[14px] text-[var(--ct-muted)]">{children}</p>;
}

export type RecordColumn = { label: string; width?: string; align?: "center" | "right"; /** left out on phones */ wide?: boolean };
export type RecordRow = { /** how it reads on a phone */ phone?: PhoneBlock;
  id: string | number;
  /** what the row is called: the panel's title and what a screen reader hears */
  name: string;
  /** one for each column; text and marks only */
  cells: React.ReactNode[];
  body?: React.ReactNode;
  foot?: React.ReactNode;
  /** opens this page instead of the panel */
  href?: string;
  /** the first cell is written once for rows that follow each other with the same group */
  group?: string;
  /** for the filters: filter key to value; more than one value as "a|b" */
  tags?: Record<string, string>;
  /** for the search box */
  find?: string;
};
export type RecordFilter = { key: string; label: string; options: { value: string; label: string }[]; start?: string };

const side = (a?: "center" | "right") => (a === "center" ? "text-center" : a === "right" ? "text-right tabular-nums" : "text-left");

/** a short word ("Not yet", "Employee code") never breaks over two lines */
const short = (c: React.ReactNode) => (typeof c === "string" && c.length <= 14 ? " whitespace-nowrap" : "");

/** on a phone a date says only what is needed (owner, 28 Dec 2026): no year when it is this year, a month once in a span */
export const shortDates = (t: string, year = String(new Date().getFullYear())) => t.replaceAll(new RegExp(`(\\d{1,2} [A-Z][a-z]{2,8}),? ${year}\\b`, "g"), "$1")
  .replace(/\b(\d{1,2}) ([A-Z][a-z]{2,8}) (to|-|–) (\d{1,2}) \2\b/g, "$1 $3 $4 $2");
const brief = (c: React.ReactNode): React.ReactNode => {
  if (typeof c === "string") return shortDates(c);
  if (isValidElement<{ children?: React.ReactNode }>(c) && c.type === "span" && typeof c.props.children === "string") return cloneElement(c, undefined, shortDates(c.props.children));
  return c;
};

export function Records({ label, title, right, columns, rows, filters = [], search, art = "nothing-yet", none = "Nothing here yet.", size = 25, startOpen = null, onOpen, flow = false }: {
  /** names the table for a screen reader */ label: string;
  /** a heading, only where a page has more than one list */ title?: string;
  /** at the right end: in the filters' row, else beside the title */ right?: React.ReactNode;
  columns: RecordColumn[]; rows: RecordRow[]; filters?: RecordFilter[];
  /** the words in the search box; left out: no search */ search?: string;
  /** on a phone: the values that need no heading (date, sender) follow each other on one line under the title */ flow?: boolean;
  art?: ArtName; none?: React.ReactNode; size?: number; startOpen?: string | number | null; onOpen?: (id: string | number) => void;
}) {
  const router = useRouter();
  const [open, show] = usePanelOpen<string | number>(startOpen);
  const close = useCallback(() => show(null), [show]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(size);
  const chosen = (f: RecordFilter) => picked[f.key] ?? f.start ?? "";
  const changed = !!q || filters.some((f) => chosen(f) !== (f.start ?? ""));
  const needle = q.trim().toLowerCase();
  const list = rows.filter((r) => filters.every((f) => !chosen(f) || (r.tags?.[f.key] ?? "").split("|").includes(chosen(f))) && (!needle || `${r.name} ${r.find ?? ""}`.toLowerCase().includes(needle)));
  const page = list.slice(0, shown);
  const now = open === null ? null : rows.find((r) => r.id === open) ?? null;
  const go = (r: RecordRow) => {
    if (r.href) { router.push(r.href); return; }
    if (open === r.id) return;
    show(r.id); onOpen?.(r.id);
  };
  const bar = rows.length > 0 && (filters.length > 0 || !!search);
  // a list whose rows hold nothing more than their cells has no arrows
  const opens = rows.some((r) => r.href || r.body);
  // on a phone a block is headed by what it is, not by its date
  const second = /^(date|day|time|when|roll|no\.?)$/i.test(columns[0]?.label ?? "") ? columns.findIndex((c, n) => n > 0 && !c.wide) : 0;
  const lead = Math.max(second, 0);
  return (
    <section aria-label={label}>
      {title && <div className="mb-3 flex min-h-9 flex-wrap items-center gap-2"><h2 className="t-h2 mr-auto text-ink-900">{title}</h2>{!bar && right}</div>}
      {bar ? (
        <FilterBar clear={changed ? () => { setPicked({}); setQ(""); setShown(size); } : null} right={right}>
          {search && <Input type="search" aria-label={search} placeholder={search} value={q} maxLength={80} className="h-9 max-sm:w-full sm:w-64!" onChange={(e) => { setQ(e.target.value); setShown(size); }} />}
          {filters.map((f) => <Filter key={f.key} label={f.label} options={f.options} value={chosen(f)} changed={chosen(f) !== (f.start ?? "")} onChange={(v) => { setPicked((p) => ({ ...p, [f.key]: v })); setShown(size); }} />)}
        </FilterBar>
      ) : right && !title && <div className="mb-4 flex justify-end gap-2">{right}</div>}
      {rows.length === 0 ? <None art={art} title={label}>{none}</None> : !page.length ? (
        <None art="no-results">Nothing matches.</None>
      ) : (
        <>
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full" aria-label={label}>
              <thead>
                <tr>
                  {columns.map((c) => <th key={c.label} scope="col" className={side(c.align) + short(c.label)} style={c.width ? { width: c.width } : undefined}>{c.label}</th>)}
                  {opens && <th className="kc-go"><span className="sr-only">Open</span></th>}
                </tr>
              </thead>
              <tbody>
                {page.map((r, i) => {
                  const same = !!r.group && page[i - 1]?.group === r.group;
                  return (
                    <tr key={r.id} data-row={opens ? "" : undefined} data-read={r.phone?.unread === undefined ? undefined : r.phone.unread ? "no" : "yes"} onClick={(e) => { if (opens && !(e.target as HTMLElement).closest("a, button, input, label")) go(r); }}>
                      {r.cells.map((c, n) => (n === 0
                        ? <th key={n} scope="row" className={side(columns[n]?.align)}>{same ? <span className="sr-only">{c}</span> : c}</th>
                        : <td key={n} className={side(columns[n]?.align) + short(c)}>{c}</td>))}
                      {opens && <td className="kc-go"><OpenButton label={`Details, ${r.name}`} href={r.href} open={now?.id === r.id} onClick={() => go(r)} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* phones: a block for each row */}
          <ul className="space-y-2 lg:hidden">
            {page.map((r) => r.phone ? (
              <li key={r.id} className="ph-list relative"><div className="ph-in"><BlockInside {...r.phone} /></div>{opens && <button type="button" className="absolute inset-0 rounded-[8px]" aria-label={`Details, ${r.name}`} onClick={() => go(r)} />}</li>
            ) : (
              <li key={r.id} className="relative flex items-center gap-3 rounded-[8px] bg-panel px-4 py-3">
                <div className={`flex min-w-0 flex-1 text-[14px] text-ink-900 ${flow ? "flex-wrap items-center gap-x-4 gap-y-1" : "flex-col gap-1"}`}>
                  {r.cells.map((c, n) => (columns[n]?.wide || c == null || c === "" || (flow && c === "Read") ? null
                    : n === lead ? <div key={n} className={`order-first text-[15px] font-semibold ${flow ? "w-full" : ""}`}>{brief(c)}</div>
                    : flow ? <div key={n} className="min-w-0 text-[13px]">{brief(c)}</div>
                    : <div key={n} className="flex gap-2 text-[13px]"><span className="w-24 shrink-0">{columns[n]?.label}</span><span className="min-w-0">{brief(c)}</span></div>))}
                </div>
                {opens && <><Icon name="caret-right" size={14} />
                <button type="button" className="absolute inset-0 rounded-[8px]" aria-label={`Details, ${r.name}`} onClick={() => go(r)} /></>}
              </li>
            ))}
          </ul>
          {list.length > shown && (
            <div className="more-row">
              <span className="text-[13px] tabular-nums text-ink-900">{page.length}/{list.length}</span>
              <Btn size={28} onClick={() => setShown((n) => n + size)}>Show more</Btn>
            </div>
          )}
        </>
      )}
      <SidePanel open={!!now} onClose={close} title={now?.name ?? ""} foot={now?.foot && <Close.Provider value={close}>{now.foot}</Close.Provider>}>
        <Close.Provider value={close}><div key={now?.id} className="space-y-6">{now?.body}</div></Close.Provider>
      </SidePanel>
    </section>
  );
}
