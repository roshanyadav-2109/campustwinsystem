"use client";
import { useState, useTransition } from "react";
import { btnGhost } from "@/components/ui";

type R = { error?: string; ok?: string; text?: string };

/** The small mark on anything AI does. */
export function AiMark({ size = 15 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><path d="M6.5 2.5L8 6.5l4 1.5-4 1.5-1.5 4L5 9.5 1 8l4-1.5z" /><path d="M12.5 1.5v3M11 3h3" strokeLinecap="round" /></svg>;
}
/** Runs one AI action. Rendered only when the feature is switched on. `into`: the text box that gets the written text. */
export function AiButton({ action, lead, item, into, quiet, children }: { action: (lead: number, item?: number) => Promise<R>; lead: number; item?: number; into?: string; quiet?: boolean; children: React.ReactNode }) {
  const [busy, go] = useTransition(), [note, setNote] = useState<R | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} className={quiet ? "inline-flex items-center gap-1.5 text-[13px] font-medium text-cx-link hover:underline disabled:opacity-50" : btnGhost}
        onClick={() => go(async () => { const r = await action(lead, item); const box = into && r.text ? document.getElementById(into) : null; if (box instanceof HTMLTextAreaElement) box.value = r.text!; setNote(r); })}>
        <AiMark />{children}
      </button>
      {note && !note.text && <span role="status" className={`text-[12.5px] ${note.error ? "text-cx-bad" : "text-cx-muted"}`}>{note.error ?? note.ok}</span>}
    </span>
  );
}
