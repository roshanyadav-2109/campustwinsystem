"use client";
import { Icon } from "@/components/icons";
import { useState, useTransition } from "react";
import { btnGhost } from "@/components/ui";

type R = { error?: string; ok?: string; text?: string };

/** The small mark on anything AI does. */
export function AiMark({ size = 15 }: { size?: number }) {
  return <Icon name="sparkle" size={size} className="inline-block" />;
}
/** Runs one AI action. Rendered only when the feature is switched on. `into`: the text box that gets the written text. */
export function AiButton({ action, lead, item, into, choice, quiet, below, children }: { action: (lead: number, item?: number, choice?: string) => Promise<R>; lead: number; item?: number; into?: string; /** a select on the page whose choice the AI needs */ choice?: string; quiet?: boolean; /** in a list: what it says goes under the button */ below?: boolean; children: React.ReactNode }) {
  const [busy, go] = useTransition(), [note, setNote] = useState<R | null>(null);
  return (
    <span className={below ? "inline-flex shrink-0 flex-col items-end gap-1" : "inline-flex flex-wrap items-center gap-2"}>
      <button type="button" disabled={busy} className={quiet ? "inline-flex items-center gap-1.5 text-[13px] font-medium text-cx-link hover:underline disabled:opacity-50" : btnGhost}
        onClick={() => go(async () => { const pick = choice ? document.getElementById(choice) : null; const r = await action(lead, item, pick instanceof HTMLSelectElement ? pick.value : undefined); const box = into && r.text ? document.getElementById(into) : null; if (box instanceof HTMLTextAreaElement) box.value = r.text!; setNote(r); })}>
        <AiMark />{busy ? "Working" : children}
      </button>
      {note && (note.error || note.ok) && <span role="status" className={`${below ? "max-w-[130px] text-right leading-4 " : ""}text-[12.5px] ${note.error ? "text-cx-bad" : "text-cx-muted"}`}>{note.error ?? note.ok}</span>}
    </span>
  );
}
