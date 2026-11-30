"use client";
import { useRef, useState } from "react";
import { finishResume, prepareResume } from "../../actions";
import { RESUME_MAX, RESUME_TYPES } from "@/lib/recruit";
import { btnGhost, inputCls } from "@/components/ui";

// HR adds or replaces a resume: the browser sends the file straight to private storage with a
// short-lived link, then the app checks it arrived and records it.
export function ResumeUpload({ applicationId }: { applicationId: number }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const file = ref.current?.files?.[0];
    setError(null);
    if (!file) return setError("Choose a file.");
    if (!RESUME_TYPES.includes(file.type)) return setError("Upload a PDF or Word file.");
    if (file.size > RESUME_MAX) return setError("A resume can be up to 3 MB.");
    setBusy(true);
    try {
      const p = await prepareResume(applicationId, file.type, file.size);
      if ("error" in p) return setError(p.error);
      const put = await fetch(p.url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) return setError("The file could not be sent. Please try again.");
      const r = await finishResume({ applicationId, key: p.key, contentType: file.type });
      if (r?.error) return setError(r.error);
      window.location.reload();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <input ref={ref} type="file" accept=".pdf,.doc,.docx" aria-label="Resume file" className={inputCls} />
      <button type="button" onClick={send} disabled={busy} className={btnGhost}>{busy ? "Uploading" : "Add resume"}</button>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
