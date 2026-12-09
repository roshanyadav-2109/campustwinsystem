"use client";
import { useState } from "react";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { ANSWER_FILE_MAX, type Mode, type PublicForm } from "@/lib/apply-form";
import { Turnstile } from "@/components/turnstile";

export function ApplyForm({ sub, opening, consent, form, src, preview }: { sub: string; opening: number; consent: string; form?: PublicForm | null; src?: string | null; preview?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [ref, setRef] = useState<string | null>(null);
  const custom = form?.published === true;
  const mode = (k: string): Mode => (custom ? (form?.builtin?.[k] as Mode | undefined) ?? "optional" : "optional");
  const show = (k: string) => mode(k) !== "hidden";
  const req = (k: string) => mode(k) === "required";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (preview) return;
    const f = new FormData(e.currentTarget);
    setError(null);
    for (const [k, v] of f.entries()) {
      if (v instanceof File && v.size > (k === "resume" ? 3 * 1024 * 1024 : ANSWER_FILE_MAX)) return setError(k === "resume" ? "The resume can be up to 3 MB." : "A file can be up to 5 MB.");
    }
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
        {ref && <p className="mt-3 text-[13.5px] text-cx-text">Your reference is <span className="font-mono font-semibold">{ref}</span>. Note it down: with your email it lets you <a href={`/careers/${sub}/status`} target="_top" className="text-cx-link underline">check your application</a> later.</p>}
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-[10px] border border-cx-line bg-cx-card p-5">
      <input type="hidden" name="opening" value={opening} />
      {src && <input type="hidden" name="src" value={src} />}
      {/* A field people never see; robots fill it in. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      {custom && form?.intro && <p className="whitespace-pre-line text-[13.5px] text-cx-text-2">{form.intro}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="a-name" className={labelCls}>Full name</label><input id="a-name" name="name" required maxLength={150} autoComplete="name" className={inputCls} /></div>
        <div><label htmlFor="a-email" className={labelCls}>Email</label><input id="a-email" name="email" type="email" required maxLength={200} autoComplete="email" className={inputCls} /></div>
        {show("phone") && <div><label htmlFor="a-phone" className={labelCls}>Phone</label><input id="a-phone" name="phone" required={req("phone")} maxLength={20} autoComplete="tel" className={inputCls} /></div>}
        {show("employer") && <div><label htmlFor="a-emp" className={labelCls}>Present employer</label><input id="a-emp" name="employer" required={req("employer")} maxLength={150} className={inputCls} /></div>}
        {show("experience") && <div><label htmlFor="a-exp" className={labelCls}>Years of experience</label><input id="a-exp" name="experience" type="number" required={req("experience")} min={0} max={60} step="0.5" className={inputCls} /></div>}
        {show("qualification") && <div><label htmlFor="a-qual" className={labelCls}>Highest qualification</label><input id="a-qual" name="qualification" required={req("qualification")} maxLength={200} className={inputCls} /></div>}
      </div>
      {show("cover") && <div><label htmlFor="a-cover" className={labelCls}>A few words about you{req("cover") ? "" : " (optional)"}</label><textarea id="a-cover" name="cover" rows={4} required={req("cover")} maxLength={2000} className={inputCls} /></div>}
      {show("resume") && <div><label htmlFor="a-resume" className={labelCls}>Resume (PDF or Word, up to 3 MB)</label><input id="a-resume" name="resume" type="file" required={req("resume")} accept=".pdf,.doc,.docx" className={inputCls} /></div>}

      {custom && (form?.questions ?? []).map((q) => {
        const id = `q-${q.id}`;
        const lab = <label htmlFor={id} className={labelCls}>{q.label}{q.required ? "" : " (optional)"}</label>;
        const help = q.help ? <p className="mt-1 text-[12.5px] text-cx-muted">{q.help}</p> : null;
        if (q.kind === "short_text") return <div key={q.id}>{lab}<input id={id} name={`q_${q.id}`} required={q.required} maxLength={300} className={inputCls} />{help}</div>;
        if (q.kind === "long_text") return <div key={q.id}>{lab}<textarea id={id} name={`q_${q.id}`} required={q.required} rows={4} maxLength={3000} className={inputCls} />{help}</div>;
        if (q.kind === "number") return <div key={q.id}>{lab}<input id={id} name={`q_${q.id}`} type="number" step="any" required={q.required} className={inputCls} />{help}</div>;
        if (q.kind === "date") return <div key={q.id}>{lab}<input id={id} name={`q_${q.id}`} type="date" required={q.required} className={inputCls} />{help}</div>;
        if (q.kind === "file") return <div key={q.id}>{lab}<input id={id} name={`f_${q.id}`} type="file" required={q.required} accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" className={inputCls} /><p className="mt-1 text-[12.5px] text-cx-muted">PDF, Word, JPEG or PNG, up to 5 MB.{q.help ? ` ${q.help}` : ""}</p></div>;
        if (q.kind === "yes_no" || q.kind === "single") {
          const opts = q.kind === "yes_no" ? ["Yes", "No"] : q.options;
          return (
            <fieldset key={q.id}>
              <legend className={labelCls}>{q.label}{q.required ? <span className="text-cx-bad"> *</span> : " (optional)"}</legend>
              <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1.5">
                {opts.map((o, i) => <label key={o} className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="radio" name={`q_${q.id}`} value={o} required={q.required && i === 0} className="h-4 w-4" />{o}</label>)}
              </div>{help}
            </fieldset>
          );
        }
        return (
          <fieldset key={q.id}>
            <legend className={labelCls}>{q.label}{q.required ? <span className="text-cx-bad"> *</span> : " (optional)"}</legend>
            <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1.5">
              {q.options.map((o) => <label key={o} className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name={`q_${q.id}`} value={o} className="h-4 w-4 rounded border-cx-line-strong" />{o}</label>)}
            </div>{help}
          </fieldset>
        );
      })}
      <label className="flex items-start gap-2 text-[13px] text-cx-text-2">
        <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 shrink-0 rounded border-cx-line-strong" />
        <span>{consent}</span>
      </label>
      {!preview && <Turnstile />}
      {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
      <button type="submit" disabled={busy} className={btnPrimary}>{preview ? "Send application (preview only)" : busy ? "Sending" : "Send application"}</button>
    </form>
  );
}
