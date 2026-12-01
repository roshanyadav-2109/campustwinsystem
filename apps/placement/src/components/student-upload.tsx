"use client";
import { useRef, useState } from "react";
import type { ActionResult } from "@/components/action-form";
import { btnGhost } from "@/components/ui";

// Picks a file, asks /api/files for a short-lived upload link, sends the file straight to private storage, then calls `save`
// (a server action that checks what really landed before it keeps the file). `fields` are read from the surrounding form
// (title, kind) by the ids given.
type Save = (key: string, mime: string, size: number, extra: Record<string, string>) => Promise<ActionResult>;
export function StudentUpload({ kind, student, save, label, accept, fields = [], id }: {
  kind: "cred" | "photo" | "resume"; student?: number; save: Save; label: string; accept: string; fields?: string[]; id: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const extra: Record<string, string> = {};
      for (const f of fields) extra[f] = (document.getElementById(`${id}-${f}`) as HTMLInputElement | HTMLSelectElement | null)?.value ?? "";
      const r = await fetch("/api/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, contentType: file.type, size: file.size, student }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "The file could not be uploaded.");
      const put = await fetch(j.url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Error("The file could not be uploaded. Try again.");
      const res = await save(j.key, file.type, file.size, extra);
      if (res?.error) throw new Error(res.error);
      setMsg({ ok: res?.ok ?? "Saved." });
      window.setTimeout(() => window.location.reload(), 600);
    } catch (e) {
      setMsg({ error: e instanceof Error ? e.message : "The file could not be uploaded." });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div>
      <input ref={input} type="file" accept={accept} className="sr-only" id={`${id}-file`} onChange={(e) => pick(e.target.files?.[0])} />
      <label htmlFor={`${id}-file`} className={`${btnGhost} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>{busy ? "Uploading" : label}</label>
      {msg?.error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{msg.error}</p>}
      {msg?.ok && <p role="status" className="mt-2 text-[13px] text-cx-text-2">{msg.ok}</p>}
    </div>
  );
}
