"use client";
import { useState } from "react";

// A line of text with a Copy button (DNS records, addresses, forwarding values).
export function CopyText({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <code className="min-w-0 break-all rounded bg-cx-raised px-1.5 py-0.5 text-[12.5px] text-cx-text">{text}</code>
      <button type="button" aria-label={label ? `Copy ${label}` : "Copy"} onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked */ } }}
        className="shrink-0 text-[12.5px] font-medium text-cx-link hover:underline">{done ? "Copied" : "Copy"}</button>
    </span>
  );
}
