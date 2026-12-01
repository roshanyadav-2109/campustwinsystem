"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";

// One row per outcome, rated 1..scaleMax with radio buttons; used by students in CampusTwin and by the public
// alumni / employer survey page.
export function RatingForm({ items, scaleMax, intro, pending, onSubmit, extra }: {
  items: { id: number; prompt: string }[]; scaleMax: number; intro: string; pending: boolean;
  onSubmit: (ratings: Record<string, number>) => void; extra?: React.ReactNode;
}) {
  const [r, setR] = useState<Record<string, number>>({});
  const answered = Object.keys(r).length;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (answered) onSubmit(r); }}>
      <p className="text-ink-500">{intro}</p>
      <ol className="space-y-3">
        {items.map((it) => (
          <li key={it.id}>
            <fieldset>
              <legend className="mb-1 text-[13.5px] text-ink-900">{it.prompt}</legend>
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: scaleMax }, (_, i) => i + 1).map((v) => (
                  <label key={v} className={`flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-sm border px-2 tabular ${r[it.id] === v ? "border-ink-900 bg-panel font-semibold" : "border-hair"}`}>
                    <input type="radio" className="sr-only" name={`q${it.id}`} value={v} checked={r[it.id] === v} onChange={() => setR({ ...r, [it.id]: v })} />{v}
                  </label>
                ))}
                {r[it.id] != null && <button type="button" className="ml-2 text-[12px] text-ink-500 hover:underline" onClick={() => { const n = { ...r }; delete n[it.id]; setR(n); }}>clear</button>}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      {extra}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending || !answered}>Send answers</Button>
        <span className="text-ink-500">{answered} of {items.length} answered</span>
      </div>
    </form>
  );
}
