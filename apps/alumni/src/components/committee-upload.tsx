"use client";
import { useRef, useState } from "react";
import { btnGhost } from "@/components/ui";

// Sends a minutes or resolution document straight to private storage and fills the form's hidden file fields.
export function CommitteeUpload({ committee }: { committee: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ key: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/committee-files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ committee, contentType: file.type, size: file.size }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "The file could not be uploaded.");
      const put = await fetch(j.url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Error("The file could not be uploaded. Try again.");
      setState({ key: j.key, name: file.name.slice(0, 120) });
    } catch (e) { setErr(e instanceof Error ? e.message : "The file could not be uploaded."); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  return (
    <div>
      <input type="hidden" name="file_key" value={state?.key ?? ""} /><input type="hidden" name="file_name" value={state?.name ?? ""} />
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" id={`cu-${committee}`} onChange={(e) => pick(e.target.files?.[0])} />
      <label htmlFor={`cu-${committee}`} className={`${btnGhost} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>{busy ? "Uploading" : state ? "Replace document" : "Attach a document (PDF or image, up to 10 MB)"}</label>
      {state && <span className="ml-3 text-[13px] text-cx-text-2">{state.name}</span>}
      {err && <p role="alert" className="mt-1 text-[13px] text-cx-bad">{err}</p>}
    </div>
  );
}
