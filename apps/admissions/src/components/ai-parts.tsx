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
