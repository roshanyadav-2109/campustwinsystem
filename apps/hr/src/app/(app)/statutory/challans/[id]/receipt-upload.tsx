"use client";
import { useRef, useState } from "react";
import { finishReceipt, prepareReceipt } from "../actions";
import { RECEIPT_MAX, RECEIPT_TYPES } from "@/lib/challan";
import { btnGhost } from "@/components/ui";

// The browser sends the receipt straight to private storage; the app then checks it arrived and keeps it with the challan.
export function ReceiptUpload({ challanId }: { challanId: number }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send() {
    const f = file.current?.files?.[0];
    setError(null);
    if (!f) return setError("Choose a file.");
    if (!RECEIPT_TYPES.includes(f.type)) return setError("Upload a PDF or an image (JPEG, PNG, WebP).");
    if (f.size > RECEIPT_MAX) return setError("A file can be up to 10 MB.");
    setBusy(true);
    try {
      const p = await prepareReceipt(challanId, f.type, f.size);
      if ("error" in p) return setError(p.error);
      const put = await fetch(p.url, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
      if (!put.ok) return setError("The file could not be sent. Please try again.");
      const r = await finishReceipt({ challanId, key: p.key, contentType: f.type, name: f.name });
      if (r?.error) return setError(r.error);
      window.location.reload();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <input ref={file} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label="Receipt file" className="text-[13px]" />
      <button type="button" onClick={send} disabled={busy} className={btnGhost}>{busy ? "Sending" : "Upload receipt"}</button>
      {error && <p role="alert" className="w-full text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
