"use client";
import { useRef, useState } from "react";
import { btnGhost } from "@/components/ui";
import { letterUploadUrl, saveLetter } from "./actions";

// Offer letter / internship completion letter: PDF up to 5 MB, straight to private storage with a short-lived link, then checked
// by the server before it is kept.
export function LetterUpload({ kind, id, label }: { kind: "offer" | "internship"; id: number; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const u = await letterUploadUrl(kind, id, file.type, file.size);
      if (u.error || !u.key || !u.url) throw new Error(u.error || "The file could not be uploaded.");
      const put = await fetch(u.url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Error("The file could not be uploaded. Try again.");
      const r = await saveLetter(kind, id, u.key, file.name);
      if (r?.error) throw new Error(r.error);
      setMsg({ ok: r?.ok ?? "Saved." });
      window.setTimeout(() => window.location.reload(), 600);
    } catch (e) {
      setMsg({ error: e instanceof Error ? e.message : "The file could not be uploaded." });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  const fid = `letter-${kind}-${id}`;
  return (
    <div>
      <input ref={input} id={fid} type="file" accept="application/pdf" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      <label htmlFor={fid} className={`${btnGhost} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>{busy ? "Uploading" : label}</label>
      {msg?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{msg.error}</p>}
      {msg?.ok && <p role="status" className="mt-2 text-[13px] text-cx-text-2">{msg.ok}</p>}
    </div>
  );
}
