"use client";
// The student's own pages (approved design, 24 Dec 2026) share these: one full-width table with headings whose rows open the side
// panel, the word or sign for a state, the way an action runs, and the notice at the bottom. A page keeps one SidePanel and says
// which row is open; the table only reports the press. Under 1024px the same rows stand as blocks, one under another.
import { BlockInside, type PhoneBlock } from "@/phone/block";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EmptyState, type ArtName } from "@/components/ui/empty";
import { Filter, FilterBar } from "@/ui/parts";
import { Checkbox, Icon, OpenButton, Sign } from "@/ui/kit";

export const money = (n: number | string) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const num = (v: number | string | null | undefined) => (v == null ? "" : Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(2));
/** "Thu 17 Dec", with the year when it is not this one. Takes a day or a moment; read in India's time. */
export function day(iso: string | null | undefined, tag = "en-IN"): string {
  if (!iso) return "";
  const at = iso.length <= 10 ? new Date(`${iso}T00:00:00+05:30`) : new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag, { timeZone: "Asia/Kolkata", ...o }).format(at);
  const year = part({ year: "numeric" }), now = new Intl.DateTimeFormat(tag, { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date());
  return `${part({ weekday: "short" })} ${part({ day: "numeric" })} ${part({ month: "short" })}${year === now ? "" : ` ${year}`}`;
}

// ------------------------------------------------------------------ states
export type StateKind = "ok" | "no" | "leave" | "act" | "word";
/** Settled: the sign alone in a list, with its word in the details (full). Someone must act: a red mark and the word. Else the word. */
export function State({ kind, word, full }: { kind: StateKind; word: string; full?: boolean }) {
  if (kind === "word") return <span className="kc-word">{word}</span>;
  if (kind === "act") return <span className="kc-word" data-tone="bad"><Icon name="warning-circle" size={18} />{word}</span>;
  return full ? <span className="kc-word" data-tone={kind === "ok" ? "ok" : kind === "no" ? "bad" : undefined}><Sign kind={kind} size={18} />{word}</span> : <Sign kind={kind} label={word} />;
}

// ------------------------------------------------------------------ the table
export type Col<T> = { head: string; cell: (row: T) => React.ReactNode; align?: "c" | "r"; width?: string; /** the name of the row on a phone */ lead?: boolean };
export type RowFilter<T> = { key: string; label: string; all: string; options: { value: string; label: string }[]; test: (row: T, value: string) => boolean; start?: string };

/** a short word never breaks over two lines */
const short = (c: React.ReactNode) => (typeof c === "string" && c.length <= 14 ? "whitespace-nowrap" : "");
const side = { c: "text-center", r: "text-right" } as const;

export function Records<T>({ title, named, rows, rowKey, name, cols, filters = [], page = 12, art = "nothing-yet", none, open, onOpen, tick, bar, right, act, first, phone }: {
  /** How a row reads on a phone, where the plain "heading, value" lines would say too much. */ phone?: (row: T) => PhoneBlock;
  /** The name of the table. Shown above it only when `named`: the page's first table is named by the page. */
  title: string; named?: boolean; rows: T[]; rowKey: (row: T) => string; name: (row: T) => string; cols: Col<T>[]; filters?: RowFilter<T>[]; page?: number;
  /** One plain line when there is nothing at all. */
  art?: ArtName; none: string;
  /** What can be done with this table as a whole, at the right end of its title. */
  right?: React.ReactNode;
  /** The page's own filter, first in the row of filters; `right` then stands at the end of that same row. */
  first?: React.ReactNode;
  /** The one thing done with a row from the list itself, as a button: "Choose", "Submit". Cells hold no buttons of their own. */
  act?: { head: string; cell: (row: T) => React.ReactNode; width?: string };
  open?: string | null; onOpen?: (key: string) => void;
  /** Rows that can be ticked. `bar` then takes the place of the filters while some are. */
  tick?: { can: (row: T) => boolean; on: Set<string>; set: (next: Set<string>) => void }; bar?: React.ReactNode;
}) {
  const start = () => Object.fromEntries(filters.map((f) => [f.key, f.start ?? ""]));
  const [pick, setPick] = useState<Record<string, string>>(start);
  const [more, setMore] = useState(1);
  const list = rows.filter((r) => filters.every((f) => !pick[f.key] || !f.options.some((o) => o.value === pick[f.key]) || f.test(r, pick[f.key])));
  const shown = list.slice(0, page * more);
  const changed = filters.some((f) => (pick[f.key] ?? "") !== (f.start ?? ""));
  const can = tick ? shown.filter(tick.can) : [];
  const allOn = can.length > 0 && can.every((r) => tick!.on.has(rowKey(r)));
  const flip = (r: T) => { const next = new Set(tick!.on); if (!next.delete(rowKey(r))) next.add(rowKey(r)); tick!.set(next); };
  const press = (r: T) => (e: React.MouseEvent) => { if (onOpen && !(e.target as HTMLElement).closest("a, button, input, label")) onOpen(rowKey(r)); };
  const lead = cols.find((c) => c.lead) ?? cols[0], last = cols[cols.length - 1];
  return (
    <section aria-label={title} className={named ? "mt-9 first:mt-0" : undefined}>
      {(named || (right && !first)) && <div className="mb-3 flex flex-wrap items-center gap-3">{named && <h2 className="t-h2">{title}</h2>}{right && !first && <div className="ml-auto flex flex-wrap gap-2">{right}</div>}</div>}
      {bar || ((first || (filters.length > 0 && rows.length > 0)) && (
        <FilterBar clear={changed ? () => { setPick(start()); setMore(1); } : null} right={first ? right : undefined}>
          {first}
          {rows.length > 0 && filters.map((f) => (
            <Filter key={f.key} label={f.label} value={pick[f.key] ?? ""} changed={(pick[f.key] ?? "") !== (f.start ?? "")} options={[{ value: "", label: f.all }, ...f.options]}
              onChange={(v) => { setPick((p) => ({ ...p, [f.key]: v })); setMore(1); }} />
          ))}
        </FilterBar>
      ))}
      {rows.length === 0 ? <EmptyState size={150} art={art} title={none || title} /> : !shown.length ? (
        <EmptyState size={150} art="no-results" title="Nothing matches these filters" />
      ) : (
        <>
          <div className="hidden overflow-x-auto lg:block">
            <table className="kc-table w-full text-left">
              <thead><tr>
                {can.length > 0 && <th className="kc-ckc"><input type="checkbox" aria-label="Choose all" checked={allOn} onChange={() => tick!.set(allOn ? new Set() : new Set(can.map(rowKey)))} /></th>}
                {cols.map((c) => <th key={c.head} scope="col" className={`${c.align ? side[c.align] : ""} ${short(c.head)}`} style={{ width: c.width }}>{c.head}</th>)}
                {act && <th style={{ width: act.width }}>{act.head}</th>}
                {onOpen && <th className="kc-go"><span className="sr-only">Details</span></th>}
              </tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={rowKey(r)} data-row={onOpen ? "" : undefined} onClick={press(r)}>
                    {can.length > 0 && <td className="kc-ckc">{tick!.can(r) && <input type="checkbox" aria-label={`Choose ${name(r)}`} checked={tick!.on.has(rowKey(r))} onChange={() => flip(r)} />}</td>}
                    {cols.map((c) => { const v = c.cell(r); return <td key={c.head} className={`${c.align ? side[c.align] : ""} ${short(v)} tabular`}>{v}</td>; })}
                    {act && <td>{act.cell(r)}</td>}
                    {onOpen && <td className="kc-go"><OpenButton label={`Details, ${name(r)}`} open={open === rowKey(r)} onClick={() => onOpen(rowKey(r))} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {phone ? <ul className="ph-list lg:hidden">{shown.map((r) => {
            const own = act?.cell(r), choose = can.length > 1 && tick!.can(r), key = rowKey(r);
            return (
              <li key={key} className={own || choose ? "is-more" : undefined}>
                {onOpen ? <button type="button" className="ph-in" onClick={() => onOpen(key)}><BlockInside {...phone(r)} /></button> : <div className="ph-in"><BlockInside {...phone(r)} /></div>}
                {choose && <div className="ph-under"><Checkbox label="Choose" checked={tick!.on.has(key)} onChange={() => flip(r)} /></div>}
                {own && <div className="ph-under">{own}</div>}
              </li>
            );
          })}</ul> : <ul className="space-y-3 lg:hidden">
            {shown.map((r) => {
              const body = (
                <>
                  <span className="flex items-start justify-between gap-3 text-[16px] font-semibold leading-[22px]"><span className="min-w-0">{lead.cell(r)}</span>{last !== lead && <span className="shrink-0 font-normal">{last.cell(r)}</span>}</span>
                  {cols.filter((c) => c !== lead && c !== last).map((c) => {
                    const v = c.cell(r);
                    return v == null || v === "" || v === false ? null : <span key={c.head} className="mt-1.5 flex justify-between gap-3 text-[14px]"><span className="shrink-0">{c.head}</span><span className="min-w-0 text-right tabular">{v}</span></span>;
                  })}
                </>
              );
              return (
                <li key={rowKey(r)} className="rounded-lg bg-panel">
                  {tick?.can(r) && <div className="px-3 pt-1"><Checkbox label="Choose" checked={tick.on.has(rowKey(r))} onChange={() => flip(r)} /></div>}
                  {onOpen ? <button type="button" className="block w-full p-4 text-left" onClick={() => onOpen(rowKey(r))}>{body}</button> : <div className="p-4">{body}</div>}
                  {act && <div className="px-4 pb-4 empty:hidden">{act.cell(r)}</div>}
                </li>
              );
            })}
          </ul>}
          {list.length > shown.length && <div className="more-row"><button type="button" className="kc-btn kc-btn-subtle kc-btn-md" onClick={() => setMore((n) => n + 1)}>Show more</button></div>}
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ doing something
type Result = { ok: boolean; message?: string; error?: string };
export type Said = { ok: boolean; text: string } | null;
/** Runs one action at a time. A success is said at the bottom of the page and the page reads its data again; a problem is kept in
 *  `problem`, for beside the button that caused it. */
export function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const run = (fn: () => Promise<Result>, after?: () => void, words = "Done.") => start(async () => {
    setProblem(null);
    let r: Result;
    try { r = await fn(); } catch { r = { ok: false, error: "That did not go through. Check your connection and try again." }; }
    if (!r.ok) { setProblem(r.error || "That did not work. Try again."); return; }
    setSaid({ ok: true, text: r.message || words });
    after?.();
    router.refresh();
  });
  /** For work that saves nothing, such as making a PDF. */
  const make = (fn: () => Promise<string | void>) => start(async () => {
    setProblem(null);
    let no: string | void;
    try { no = await fn(); } catch { no = "That did not work. Check your connection and try again."; }
    if (no) { setProblem(no); setSaid({ ok: false, text: no }); }
  });
  const hush = useCallback(() => setSaid(null), []);
  return { pending, run, make, problem, setProblem, said, setSaid, hush };
}

/** Opens a file whose link has to be asked for first. The tab opens with the press, so the browser does not stop it. */
export function openLink(link: () => Promise<{ ok: true; url: string } | { ok: false; error: string }>): Promise<string | void> {
  const w = window.open("about:blank", "_blank");
  return link().then((r) => {
    if (r.ok && w) { w.opener = null; w.location.href = r.url; return; }
    w?.close();
    return r.ok ? "Allow pop-ups for this page, then open it again." : r.error;
  }, () => { w?.close(); return "It could not be opened. Try again."; });
}

/** The notice at the bottom: what was done. It goes by itself after twelve seconds. */
export function Notice({ said, onClose }: { said: Said; onClose: () => void }) {
  useEffect(() => { if (!said) return; const t = setTimeout(onClose, 12_000); return () => clearTimeout(t); }, [said, onClose]);
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-4 bottom-24 z-[70] mx-auto w-fit max-w-[560px] lg:bottom-6 print:hidden">
      {said && (
        <div className="flex items-center gap-3 rounded-lg bg-white py-2 pl-4 pr-2" style={{ boxShadow: "var(--k-float, 0 8px 28px rgb(0 0 0 / .12))" }}>
          {said.ok ? <Sign kind="ok" size={18} /> : <span className="text-down"><Icon name="warning-circle" size={18} /></span>}
          <span>{said.text}</span>
          <button type="button" className="kc-btn kc-btn-ghost kc-btn-sm" onClick={onClose}>Close</button>
        </div>
      )}
    </div>
  );
}

/** A line the whole page needs to know: a red mark when it is a problem. */
export function Line({ bad, children }: { bad?: boolean; children: React.ReactNode }) {
  return bad ? <p role="status" className="kc-warn mb-4"><Icon name="warning-circle" size={18} /><span>{children}</span></p> : <p className="mb-4">{children}</p>;
}
