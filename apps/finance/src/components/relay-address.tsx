"use client";
import { useState } from "react";
import { btnQuiet } from "@/components/ui";

export function RelayAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <p className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-cx-muted">
      <span>Allow this address in your gateway dashboard if it asks: <span className="font-medium text-cx-text">{address}</span></span>
      <button type="button" className={btnQuiet} onClick={() => { navigator.clipboard?.writeText(address).then(() => setCopied(true)); }}>{copied ? "Copied" : "Copy"}</button>
    </p>
  );
}
