"use client";
import { useState } from "react";
import { makePasswordLink, resetSecondStep, type Kind } from "@/app/dashboard/sign-in-help-actions";

// "Sign-in help" on a person's record: a one-time set-your-password link for a new person (shown on screen, no
// email), and a 2-step reset for someone who lost their device. Both are written to the access log.
export function SignInHelp({ kind, id, name, via = "school", compact = false }: { kind: Kind; id: number; name: string; via?: "school" | "console"; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  async function makeLink() {
    setBusy(true); setMsg(null); setLink(null);
    const r = await makePasswordLink(kind, id, via);
    setBusy(false);
    if (!r.ok) setMsg({ ok: false, text: r.error }); else setLink(r.url);
  }
  async function reset() {
    setBusy(true); setMsg(null); setLink(null); setConfirm(false);
    const r = await resetSecondStep(kind, id, via);
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: r.removed ? `Done. ${r.name} will set up a new passkey or authenticator at the next sign-in with a password.` : `${r.name} had no passkey or authenticator. Nothing to remove.` } : { ok: false, text: r.error });
  }
  const btn = "rounded-sm border border-hair bg-white px-2.5 py-1 text-[12.5px] text-ink-900 hover:bg-panel disabled:opacity-60";
  return (
    <div className={compact ? "inline-block" : ""}>
      <button type="button" className="text-[12.5px] text-[#0F6CBD] hover:underline" onClick={() => setOpen((o) => !o)}>{open ? "Hide sign-in help" : "Sign-in help"}</button>
      {open && (
        <div className="mt-2 max-w-[520px] space-y-2 rounded-sm border border-hair bg-panel p-3 text-[13px] text-ink-900">
          <p className="text-ink-700">For {name}. Nothing is emailed; you give the person the link yourself.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={busy} onClick={makeLink}>Make a set-your-password link</button>
            {!confirm
              ? <button type="button" className={btn} disabled={busy} onClick={() => setConfirm(true)}>Reset 2-step</button>
              : <button type="button" className={`${btn} border-down text-down`} disabled={busy} onClick={reset}>Yes, remove their passkey and authenticator</button>}
          </div>
          {link && (
            <div>
              <p className="text-ink-700">Valid for 24 hours, works once. The person sets a password, then sets up a passkey.</p>
              <div className="mt-1 flex gap-2">
                <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="h-8 min-w-0 flex-1 rounded-sm border border-hair bg-white px-2 text-[12px]" />
                <button type="button" className={btn} onClick={() => navigator.clipboard?.writeText(link).catch(() => {})}>Copy</button>
              </div>
            </div>
          )}
          {msg && <p role="status" className={msg.ok ? "text-ink-900" : "text-down"}>{msg.text}</p>}
        </div>
      )}
    </div>
  );
}
