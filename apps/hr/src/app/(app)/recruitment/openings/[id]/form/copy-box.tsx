"use client";
import { useState } from "react";
import { btnGhost, inputCls } from "@/components/ui";

export function CopyBox({ label, value, compact }: { label: string; value: string; compact?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* the field can be copied by hand */ }
  }
  return (
    <div>
      {!compact && <p className="mb-1 font-medium text-cx-text">{label}</p>}
      <div className="flex gap-2">
        {compact && <span className="w-24 shrink-0 self-center text-cx-muted">{label}</span>}
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} className={inputCls} />
        <button type="button" onClick={copy} className={btnGhost}>{done ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}
