"use client";
import { createContext, useContext, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";

// Tick several rows and act on them at once (approve leave, ...). The list stays server-rendered: each row
// holds a <BulkTick id>, and the bar under the list does the action. The action runs the same per-row
// checks as the single button and returns the rows it could not do, with the reason shown on each.
export type BulkResult = { done: number; failed: { id: number; error: string }[] };
type Ctx = { show: boolean; on: Set<number>; flip: (id: number) => void; errors: Record<number, string>; busy: boolean };
const BulkCtx = createContext<Ctx | null>(null);

export function BulkProvider({ ids, verb, doneLabel, action, children }: {
  /** The rows that can be acted on, in list order. */
  ids: number[];
  /** "Approve" */
  verb: string;
  /** "Approved" (default: verb + "d") */
  doneLabel?: string;
  action: (ids: number[]) => Promise<BulkResult>;
  children: React.ReactNode;
}) {
  const [on, setOn] = useState<Set<number>>(new Set());
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const live = ids.filter((id) => on.has(id));
  const all = ids.length > 0 && live.length === ids.length;
  const flip = (id: number) => setOn((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = () => start(async () => {
    setMsg(null); setErrors({});
    const r = await action(live);
    setErrors(Object.fromEntries(r.failed.map((f) => [f.id, f.error])));
    setOn(new Set(r.failed.map((f) => f.id)));
    setMsg(`${doneLabel ?? `${verb}d`} ${r.done}${r.failed.length ? `. ${r.failed.length} could not be done; the reason is on each.` : "."}`);
  });
  return (
    <BulkCtx.Provider value={{ show: ids.length > 1, on, flip, errors, busy }}>
      {children}
      {/* under the list, and kept in view at the bottom of the screen while scrolling through it */}
      {ids.length > 1 && (
        <div className="sticky bottom-0 z-10 mt-3 flex flex-wrap items-center gap-3 rounded-md border border-hair bg-white/95 px-3 py-2 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
          <label className="flex min-h-11 items-center gap-2 text-[14px] text-ink-900 lg:min-h-0">
            <input type="checkbox" className="h-5 w-5" checked={all} disabled={busy}
              ref={(el) => { if (el) el.indeterminate = live.length > 0 && !all; }}
              onChange={() => setOn(all ? new Set() : new Set(ids))} />
            Select all waiting ({ids.length})
          </label>
          <Button disabled={busy || live.length === 0} onClick={run}>
            {busy ? "Saving…" : `${verb} selected${live.length ? ` (${live.length})` : ""}`}
          </Button>
          {msg && <span role="status" className="text-[13px] font-medium text-ink-900">{msg}</span>}
        </div>
      )}
    </BulkCtx.Provider>
  );
}

/** The tick box on one row (shown only inside a BulkProvider with more than one row). */
export function BulkTick({ id, label }: { id: number; label: string }) {
  const c = useContext(BulkCtx);
  if (!c?.show) return c?.errors[id] ? <span role="alert" className="text-[12px] font-medium text-down">{c.errors[id]}</span> : null;
  return (
    <span className="inline-flex flex-col">
      <label className="inline-flex min-h-11 items-center gap-2 text-[13px] text-ink-700 lg:min-h-0">
        <input type="checkbox" className="h-5 w-5" aria-label={`Select ${label}`} checked={c.on.has(id)} disabled={c.busy} onChange={() => c.flip(id)} />
        Select
      </label>
      {c.errors[id] && <span role="alert" className="text-[12px] font-medium text-down">{c.errors[id]}</span>}
    </span>
  );
}
