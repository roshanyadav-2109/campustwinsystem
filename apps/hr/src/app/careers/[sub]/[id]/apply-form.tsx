"use client";
import { useState } from "react";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";

export function ApplyForm({ sub, opening, consent }: { sub: string; opening: number; consent: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [ref, setRef] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const file = f.get("resume");
    setError(null);
    if (file instanceof File && file.size > 3 * 1024 * 1024) return setError("The resume can be up to 3 MB.");
    setBusy(true);
    try {
      const r = await fetch(`/careers/${sub}/apply`, { method: "POST", body: f });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; ref?: string };
      if (j.ok) { setRef(j.ref ?? null); setDone(true); }
      else setError(j.error ?? "Your application could not be sent. Please try again.");
    } catch {
      setError("Your application could not be sent. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="rounded-[10px] border border-cx-line bg-cx-card p-6">
        <p className="text-[16px] font-semibold text-cx-text">Thank you, your application has been received.</p>
        <p className="mt-1 text-[13.5px] text-cx-muted">We will contact you if your profile matches the post.</p>
        {ref && <p className="mt-3 text-[13.5px] text-cx-text">Your reference is <span className="font-mono font-semibold">{ref}</span>. Note it down: with your email it lets you <a href={`/careers/${sub}/status`} className="text-cx-link underline">check your application</a> later.</p>}
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
      <input type="hidden" name="opening" value={opening} />
      {/* A field people never see; robots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="a-name" className={labelCls}>Full name</label><input id="a-name" name="name" required maxLength={150} autoComplete="name" className={inputCls} /></div>
        <div><label htmlFor="a-email" className={labelCls}>Email</label><input id="a-email" name="email" type="email" required maxLength={200} autoComplete="email" className={inputCls} /></div>
        <div><label htmlFor="a-phone" className={labelCls}>Phone</label><input id="a-phone" name="phone" maxLength={20} autoComplete="tel" className={inputCls} /></div>
        <div><label htmlFor="a-emp" className={labelCls}>Present employer</label><input id="a-emp" name="employer" maxLength={150} className={inputCls} /></div>
        <div><label htmlFor="a-exp" className={labelCls}>Years of experience</label><input id="a-exp" name="experience" type="number" min={0} max={60} step="0.5" className={inputCls} /></div>
        <div><label htmlFor="a-qual" className={labelCls}>Highest qualification</label><input id="a-qual" name="qualification" maxLength={200} className={inputCls} /></div>
      </div>
      <div><label htmlFor="a-cover" className={labelCls}>A few words about you (optional)</label><textarea id="a-cover" name="cover" rows={4} maxLength={2000} className={inputCls} /></div>
      <div><label htmlFor="a-resume" className={labelCls}>Resume (PDF or Word, up to 3 MB)</label><input id="a-resume" name="resume" type="file" accept=".pdf,.doc,.docx" className={inputCls} /></div>
      <label className="flex items-start gap-2 text-[13px] text-cx-text-2">
        <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 shrink-0 rounded border-cx-line-strong" />
        <span>{consent}</span>
      </label>
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <button type="submit" disabled={busy} className={btnPrimary}>{busy ? "Sending" : "Send application"}</button>
    </form>
  );
}
