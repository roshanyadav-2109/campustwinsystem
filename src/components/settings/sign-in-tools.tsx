"use client";
// Help with one person's sign-in, inside a side panel: a one-time link to set a PIN, the devices they are signed in on, and
// taking away a lost fingerprint or authenticator. The same actions as src/components/sign-in-help.tsx; both write to the access log.
import { useState } from "react";
import { Btn } from "@/ui/parts";
import { ConfirmDialog, FactsTable, Icon, Sign } from "@/ui/kit";
import { devicesOfPerson, makePasswordLink, resetSecondStep, signOutPersonDevice, type Kind, type PersonDevice } from "@/app/dashboard/sign-in-help-actions";
import { CopyLine } from "./kit";

const seen = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function SignInTools({ kind, id, name, via = "school" }: { kind: Kind; id: number; name: string; via?: "school" | "console" }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [devices, setDevices] = useState<PersonDevice[] | null>(null);
  const run = async (job: () => Promise<{ ok: boolean; text: string } | null>) => {
    setBusy(true); setSaid(null);
    try { setSaid(await job()); } catch { setSaid({ ok: false, text: "That did not go through. Check your connection and try again." }); }
    setBusy(false);
  };
  const readDevices = async () => {
    const r = await devicesOfPerson(kind, id, via);
    if (!r.ok) return { ok: false, text: r.error };
    setDevices(r.devices);
    return null;
  };
  return (
    <section>
      <h3 className="t-h2 mb-3">Help with sign-in</h3>
      <div className="flex flex-wrap gap-2">
        <Btn size={28} disabled={busy} onClick={() => run(async () => { setLink(null); const r = await makePasswordLink(kind, id, via); if (!r.ok) return { ok: false, text: r.error }; setLink(r.url); return null; })}>Make a PIN link</Btn>
        <Btn size={28} disabled={busy} onClick={() => run(async () => { setLink(null); return readDevices(); })}>Devices</Btn>
        <Btn size={28} disabled={busy} onClick={() => setAsking(true)}>Lost phone or fingerprint</Btn>
      </div>
      {link && <div className="mt-4 space-y-2"><CopyLine value={link} label={`PIN link for ${name}`} /><p className="text-[12.5px]">Give it to {name} yourself; nothing is emailed. It works once, for 24 hours. They choose a 6-digit PIN with it (it also resets a forgotten PIN).</p></div>}
      {devices && (devices.length === 0 ? <p className="mt-4">No device has signed in yet.</p> : (
        <ul className="mt-4 grid gap-2">
          {devices.map((d) => (
            <li key={d.id} className="kc-sec rounded-[8px] bg-[#f4f4f4] p-4">
              <div className="mb-3 flex items-center gap-3"><b className="mr-auto min-w-0 truncate text-[14px] font-semibold">{d.name ?? "Unnamed device"}</b><Btn size={28} disabled={busy} onClick={() => run(async () => { const r = await signOutPersonDevice(kind, id, d.id, via); if (!r.ok) return { ok: false, text: r.error }; await readDevices(); return { ok: true, text: `${r.name} is signed out.` }; })}>Sign out</Btn></div>
              <FactsTable facts={[["Browser", [d.browser, d.os].filter(Boolean).join(" on ") || "Not known"], ["Last used", seen(d.last_seen)], ["City", d.city], ["IP address", d.ip]]} />
            </li>
          ))}
        </ul>
      ))}
      {said && <p role={said.ok ? "status" : "alert"} className={`mt-4 ${said.ok ? "kc-fine" : "kc-warn"}`}>{said.ok ? <Sign kind="ok" size={18} /> : <Icon name="warning-circle" size={18} />}{said.text}</p>}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} title={`Remove ${name}'s fingerprint and authenticator?`} confirm="Remove both" busy={busy}
        onConfirm={() => run(async () => {
          setLink(null);
          const r = await resetSecondStep(kind, id, via);
          setAsking(false);
          return r.ok ? { ok: true, text: r.removed ? `Done. ${r.name} confirms each computer or phone again with Google or Microsoft.` : `${r.name} had no fingerprint or authenticator. Their remembered devices are forgotten.` } : { ok: false, text: r.error };
        })}>
        Their remembered devices are forgotten too: they confirm each computer or phone again with Google or Microsoft.
      </ConfirmDialog>
    </section>
  );
}
