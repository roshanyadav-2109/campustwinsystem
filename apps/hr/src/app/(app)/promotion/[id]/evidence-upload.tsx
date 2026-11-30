"use client";
import { useRef, useState } from "react";
import { finishEvidence, prepareEvidence } from "../actions";
import { EVIDENCE_MAX, EVIDENCE_TYPES } from "@/lib/recruit";
import { btnGhost, inputCls, labelCls } from "@/components/ui";

// The browser sends the file straight to private storage with a short-lived link; the app then
// checks it arrived and records it against the file (and a section, if chosen).
export function EvidenceUpload({ caseId, sections }: { caseId: number; sections: { key: string; title: string }[] }) {
  const file = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [section, setSection] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const f = file.current?.files?.[0];
    setError(null);
    if (!f) return setError("Choose a file.");
    if (!EVIDENCE_TYPES.includes(f.type)) return setError("Upload a PDF, Word file or image.");
    if (f.size > EVIDENCE_MAX) return setError("A file can be up to 10 MB.");
    setBusy(true);
    try {
      const p = await prepareEvidence(caseId, f.type, f.size);
      if ("error" in p) return setError(p.error);
      const put = await fetch(p.url, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
      if (!put.ok) return setError("The file could not be sent. Please try again.");
      const r = await finishEvidence({ caseId, key: p.key, section, title: title.trim() || f.name, contentType: f.type });
      if (r?.error) return setError(r.error);
      window.location.reload();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div><label htmlFor="ev-title" className={labelCls}>Name</label><input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="For example, Research paper in a journal" className={inputCls} /></div>
      <div><label htmlFor="ev-sec" className={labelCls}>For section</label>
        <select id="ev-sec" value={section} onChange={(e) => setSection(e.target.value)} className={inputCls}>
          <option value="">General</option>{sections.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}
        </select></div>
      <div className="sm:col-span-2"><label htmlFor="ev-file" className={labelCls}>File (PDF, Word or image, up to 10 MB)</label><input id="ev-file" ref={file} type="file" accept={EVIDENCE_TYPES.join(",")} className={inputCls} /></div>
      <div className="sm:col-span-2">
        <button type="button" onClick={send} disabled={busy} className={btnGhost}>{busy ? "Uploading" : "Add evidence"}</button>
        {error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{error}</p>}
      </div>
    </div>
  );
}
