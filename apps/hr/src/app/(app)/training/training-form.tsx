"use client";
import { useRef, useState } from "react";
import { prepareUpload } from "@/app/(app)/people-actions";
import { addTraining } from "./actions";
import { DOC_MAX_BYTES, DOC_TYPES } from "@/lib/people";
import { TRAINING_KINDS } from "@/lib/recruit";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

// People choose a person only when they are HR; everyone else records their own training.
export function TrainingForm({ people, selfId }: { people: { id: number; full_name: string; code: string }[] | null; selfId: number | null }) {
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const emp = Number(f.get("employee_id") ?? selfId);
    const file = f.get("certificate");
    setError(null);
    if (!emp) return setError("Choose the person.");
    let certKey: string | null = null;
    let certType: string | null = null;
    setBusy(true);
    try {
      if (file instanceof File && file.size) {
        if (!DOC_TYPES.includes(file.type)) return setError("Upload a PDF, Word file or image.");
        if (file.size > DOC_MAX_BYTES) return setError("A file can be up to 10 MB.");
        const p = await prepareUpload(emp, file.type, file.size);
        if ("error" in p) return setError(p.error);
        const put = await fetch(p.url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
        if (!put.ok) return setError("The certificate could not be sent. Please try again.");
        certKey = p.key;
        certType = file.type;
      }
      const r = await addTraining({
        employeeId: emp, title: String(f.get("title") ?? ""), kind: String(f.get("kind") ?? ""), provider: String(f.get("provider") ?? ""),
        from: String(f.get("from") ?? ""), to: String(f.get("to") ?? ""), hours: String(f.get("hours") ?? ""), mode: String(f.get("mode") ?? ""), certKey, certType,
      });
      if (r?.error) return setError(r.error);
      window.dispatchEvent(new CustomEvent("eternity:toast", { detail: "Training recorded." }));
      form.current?.reset();
      window.location.reload();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={form} onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      {people && (
        <div className="sm:col-span-2"><label htmlFor="tr-e" className={labelCls}>Person</label>
          <select id="tr-e" name="employee_id" defaultValue={selfId ?? ""} required className={inputCls}><option value="" disabled>Choose</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}</select></div>
      )}
      <div className="sm:col-span-2"><label htmlFor="tr-t" className={labelCls}>Programme</label><input id="tr-t" name="title" required maxLength={200} className={inputCls} /></div>
      <div><label htmlFor="tr-k" className={labelCls}>Kind</label><select id="tr-k" name="kind" defaultValue="workshop" className={inputCls}>{TRAINING_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor="tr-p" className={labelCls}>Organised by</label><input id="tr-p" name="provider" maxLength={200} className={inputCls} /></div>
      <div><label htmlFor="tr-f" className={labelCls}>From</label><input id="tr-f" name="from" type="date" required className={inputCls} /></div>
      <div><label htmlFor="tr-to" className={labelCls}>To (if more than a day)</label><input id="tr-to" name="to" type="date" className={inputCls} /></div>
      <div><label htmlFor="tr-h" className={labelCls}>Hours</label><input id="tr-h" name="hours" type="number" min={0} max={5000} step="0.5" className={inputCls} /></div>
      <div><label htmlFor="tr-m" className={labelCls}>How</label><select id="tr-m" name="mode" className={inputCls}><option value="offline">In person</option><option value="online">Online</option></select></div>
      <div className="sm:col-span-2"><label htmlFor="tr-c" className={labelCls}>Certificate (PDF, Word or image, up to 10 MB)</label><input id="tr-c" name="certificate" type="file" accept={DOC_TYPES.join(",")} className={inputCls} /></div>
      <div className="sm:col-span-2">
        <button type="submit" disabled={busy} className={btnPrimary}>{busy ? "Saving" : "Add training"}</button>
        {error && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{error}</p>}
      </div>
    </form>
  );
}
