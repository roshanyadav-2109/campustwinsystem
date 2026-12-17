"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

export type UploadStart = (a: { kind: string; name: string; type: string; size: number }) => Promise<{ error?: string; url?: string; key?: string }>;
export type UploadFinish = (a: { kind: string; key: string; name: string }) => Promise<{ error?: string; ok?: string }>;

const TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const MAX = 10 * 1024 * 1024;

// Picks a file, gets a short upload link, sends the file straight to storage, then tells the app so it can be recorded.
export function DocUpload({ kind, label, start, finish }: { kind: string; label: string; start: UploadStart; finish: UploadFinish }) {
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setMsg(null);
    if (!TYPES.includes(file.type)) { setMsg({ bad: true, text: "Upload a PDF, JPG, PNG or WebP file." }); return; }
    if (file.size < 1 || file.size > MAX) { setMsg({ bad: true, text: "A file can be at most 10 MB." }); return; }
    setBusy(true);
    try {
      const s = await start({ kind, name: file.name, type: file.type, size: file.size });
      if (s.error || !s.url || !s.key) { setMsg({ bad: true, text: s.error ?? "Could not start the upload." }); return; }
      let put: Response;
      try { put = await fetch(s.url, { method: "PUT", headers: { "Content-Type": file.type }, body: file }); } catch { put = new Response(null, { status: 0 }); }
      if (!put.ok) { setMsg({ bad: true, text: "The file could not be uploaded. Try again." }); return; }
      const f = await finish({ kind, key: s.key, name: file.name });
      if (f.error) { setMsg({ bad: true, text: f.error }); return; }
      setMsg({ bad: false, text: f.ok ?? "Uploaded." });
      router.refresh();
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }

  return (
    <div>
      <input ref={ref} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" aria-label={`Choose a file for ${label}`} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => ref.current?.click()}
        className="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-cx-line-strong bg-cx-card px-3 text-[13px] font-medium text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-50">
        {busy ? "Uploading" : "Choose file"}
      </button>
      {msg && <p role={msg.bad ? "alert" : "status"} className={`mt-1 text-[12.5px] ${msg.bad ? "text-cx-bad" : "text-cx-muted"}`}>{msg.text}</p>}
    </div>
  );
}
