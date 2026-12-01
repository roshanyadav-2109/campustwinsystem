"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

// Uploads an MoU or other company file through the company's upload route (files up to 5 MB), then refreshes the page.
export function CompanyFileUpload({ companyId }: { companyId: number }) {
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/office/companies/${companyId}/upload`, { method: "POST", body: new FormData(e.currentTarget) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) setMsg({ ok: false, text: j.error ?? "The file could not be uploaded." });
      else { setMsg({ ok: true, text: "File uploaded." }); ref.current?.reset(); router.refresh(); }
    } catch {
      setMsg({ ok: false, text: "The file could not be uploaded." });
    } finally { setBusy(false); }
  }
  return (
    <form ref={ref} onSubmit={submit} className="grid gap-3 sm:grid-cols-4">
      <div><label className={labelCls}>Kind</label>
        <select name="kind" className={inputCls} defaultValue="mou"><option value="mou">MoU</option><option value="jd">Job description</option><option value="brochure">Brochure</option><option value="other">Other</option></select></div>
      <div><label className={labelCls}>Title</label><input name="title" maxLength={200} className={inputCls} placeholder="MoU 2026-27" /></div>
      <div><label className={labelCls}>Valid until</label><input name="valid_until" type="date" className={inputCls} /></div>
      <div><label className={labelCls}>File (PDF, JPEG, PNG; up to 5 MB)</label><input name="file" type="file" required accept="application/pdf,image/jpeg,image/png" className="text-[13px]" /></div>
      <div className="sm:col-span-4 flex items-center gap-3">
        <button type="submit" disabled={busy} className={btnPrimary}>{busy ? "Uploading" : "Upload"}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-[13px] ${msg.ok ? "text-cx-text-2" : "text-cx-bad"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}
