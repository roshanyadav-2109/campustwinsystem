"use client";
import { useState } from "react";
import { btnGhost, btnQuiet } from "@/components/ui";
import { syncStep } from "./instant-actions";

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className={btnQuiet} onClick={() => { navigator.clipboard?.writeText(text).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy"}</button>;
}

export function SyncNow({ gateway }: { gateway: number }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [bad, setBad] = useState(false);
  async function go() {
    setBusy(true); setBad(false); setSaid("");
    let cursor: Record<string, unknown> | null = null, done = 0;
    try {
      for (let i = 0; i < 200; i++) {
        const r: Awaited<ReturnType<typeof syncStep>> = await syncStep(gateway, cursor);
        if (r.error) { setSaid(r.error); setBad(true); break; }
        done += r.imported ?? 0;
        cursor = r.next ?? null;
        if (!cursor) { setSaid(`${done} recorded${r.review ? `, ${r.review} to review` : ""}.`); break; }
        setSaid(`Syncing: ${done} recorded so far`);
      }
    } catch { setSaid("The connection was lost. Try again."); setBad(true); }
    setBusy(false);
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <button type="button" className={btnGhost} disabled={busy} onClick={go}>{busy ? "Syncing" : "Update now"}</button>
      <span aria-live="polite" className={`text-[13px] ${bad ? "text-cx-bad" : "text-cx-muted"}`}>{said}</span>
    </div>
  );
}
