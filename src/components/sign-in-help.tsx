"use client";
import { useState } from "react";
import { devicesOfPerson, makePasswordLink, resetSecondStep, signOutPersonDevice, type Kind, type PersonDevice } from "@/app/dashboard/sign-in-help-actions";

// "Sign-in help" on a person's record: a one-time set-your-PIN link for a new person (shown on screen, no
// email), and a 2-step reset for someone who lost their device. Both are written to the access log.
export function SignInHelp({ kind, id, name, via = "school", compact = false }: { kind: Kind; id: number; name: string; via?: "school" | "console"; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [devices, setDevices] = useState<PersonDevice[] | null>(null);

  async function showDevices() {
    setBusy(true); setMsg(null); setLink(null);
    const r = await devicesOfPerson(kind, id, via);
    setBusy(false);
    if (!r.ok) setMsg({ ok: false, text: r.error }); else setDevices(r.devices);
  }
  async function signOutDevice(deviceId: string) {
    setBusy(true); setMsg(null);
    const r = await signOutPersonDevice(kind, id, deviceId, via);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); setBusy(false); return; }
    const l = await devicesOfPerson(kind, id, via);
    setBusy(false);
    if (l.ok) setDevices(l.devices);
    setMsg({ ok: true, text: `${r.name} is signed out.` });
  }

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
    setMsg(r.ok ? { ok: true, text: r.removed ? `Done. ${r.name} confirms each computer or phone again with Google or Microsoft.` : `${r.name} had no fingerprint or authenticator. Their remembered devices are forgotten.` } : { ok: false, text: r.error });
  }
  const btn = "rounded-sm border border-hair bg-white px-2.5 py-1 text-[12.5px] text-ink-900 hover:bg-panel disabled:opacity-60";
  return (
    <div className={compact ? "inline-block" : ""}>
      <button type="button" className="text-[12.5px] text-[#2a5ee0] hover:underline" onClick={() => setOpen((o) => !o)}>{open ? "Hide sign-in help" : "Sign-in help"}</button>
      {open && (
        <div className="mt-2 max-w-[520px] space-y-2 rounded-sm border border-hair bg-panel p-3 text-[13px] text-ink-900">
          <p className="text-ink-700">For {name}. Nothing is emailed; you give the person the link yourself.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={busy} onClick={makeLink}>Make a set-your-PIN link</button>
            <button type="button" className={btn} disabled={busy} onClick={showDevices}>Devices</button>
            {!confirm
              ? <button type="button" className={btn} disabled={busy} onClick={() => setConfirm(true)}>Reset 2-step</button>
              : <button type="button" className={`${btn} border-down text-down`} disabled={busy} onClick={reset}>Yes, remove their fingerprint and authenticator</button>}
          </div>
          {link && (
            <div>
              <p className="text-ink-700">Valid for 24 hours, works once. The person chooses a 6-digit PIN with it (it also resets a forgotten PIN).</p>
              <div className="mt-1 flex gap-2">
                <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="h-8 min-w-0 flex-1 rounded-sm border border-hair bg-white px-2 text-[12px]" />
                <button type="button" className={btn} onClick={() => navigator.clipboard?.writeText(link).catch(() => {})}>Copy</button>
              </div>
            </div>
          )}
          {devices && (
            <div>
              {devices.length === 0 && <p className="text-ink-700">No device has signed in to this login yet.</p>}
              <ul className="divide-y divide-hair rounded-sm border border-hair bg-white">
                {devices.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-2 px-2 py-1.5 text-[12.5px]">
                    <span className="min-w-0 flex-1"><b>{d.name ?? "Unnamed device"}</b> {[d.browser, d.os].filter(Boolean).join(" on ") || "browser"}{d.ip ? ` IP ${d.ip}` : ""}{d.city ? ` ${d.city}` : ""} last seen {new Date(d.last_seen).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
                    <button type="button" className={btn} disabled={busy} onClick={() => signOutDevice(d.id)}>Sign out</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {msg && <p role="status" className={msg.ok ? "text-ink-900" : "text-down"}>{msg.text}</p>}
        </div>
      )}
    </div>
  );
}
