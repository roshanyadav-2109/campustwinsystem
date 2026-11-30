"use client";
import { useRef, useState } from "react";
import { finishUpload, prepareUpload } from "@/app/(app)/people-actions";
import { DOC_KINDS, DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

// The browser sends the file straight to private storage with a short-lived
// link; the app then checks it arrived and records it.
export function DocUpload({ employeeId }: { employeeId: number }) {
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const file = f.get("file");
    setError(null);
    if (!(file instanceof File) || !file.size) return setError("Choose a file.");
    if (!DOC_TYPES.includes(file.type)) return setError("Upload a PDF, Word file or image (JPEG, PNG, WebP).");
    if (file.size > DOC_MAX_BYTES) return setError("A file can be up to 10 MB.");
    setBusy(true);
    try {
      const prepared = await prepareUpload(employeeId, file.type, file.size);
      if ("error" in prepared) return setError(prepared.error);
      const put = await fetch(prepared.url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!put.ok) return setError("The file could not be sent. Please try again.");
      const res = await finishUpload({
        employeeId, key: prepared.key, kind: String(f.get("kind") ?? ""), title: String(f.get("title") ?? "").trim() || file.name,
        expiresOn: String(f.get("expires_on") ?? ""), contentType: file.type, size: file.size,
      });
      if (res?.error) return setError(res.error);
      form.current?.reset();
      window.dispatchEvent(new CustomEvent("eternity:toast", { detail: "File added." }));
      window.location.reload();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={form} onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor="doc-kind" className={labelCls}>Kind</label>
        <select id="doc-kind" name="kind" defaultValue="other" className={inputCls}>
          {DOC_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="doc-title" className={labelCls}>Name</label>
        <input id="doc-title" name="title" maxLength={200} placeholder="For example, MSc certificate" className={inputCls} />
      </div>
      <div>
        <label htmlFor="doc-file" className={labelCls}>File (PDF, Word or image, up to 10 MB)</label>
        <input id="doc-file" name="file" type="file" accept={DOC_TYPES.join(",")} className={inputCls} />
      </div>
      <div>
        <label htmlFor="doc-exp" className={labelCls}>Expires on (if it does)</label>
        <input id="doc-exp" name="expires_on" type="date" className={inputCls} />
      </div>
      <div className="sm:col-span-2">
        <button type="submit" disabled={busy} className={btnPrimary}>{busy ? "Uploading" : "Add file"}</button>
        {error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{error}</p>}
      </div>
    </form>
  );
}
