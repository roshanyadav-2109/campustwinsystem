"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useTransition } from "react";
import { Section, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Empty } from "@/components/ui";
import { TABLET_KINDS, kindLabel } from "@/lib/device-signin";
import { saveTablet, tabletCode, stopTablet, savePinSetting, savePerson } from "./actions";

type Dev = { id: string; name: string; kind: string; unit_id: number | null; unit: string | null; idle: number; pin_required: boolean | null; state: string; enrol_expires: string | null; last_used_at: string | null; now: string | null };
type Person = { staff_id: number; name: string; code: string | null; photo: string | null; units: string | null; enabled: boolean; has_pin: boolean; locked: boolean; expired: boolean; pin_months: number | null; has_login: boolean; last_signin_at: string | null };
type Unit = { id: number; name: string; kind: string };

const STATE: Record<string, string> = { active: "Working", waiting: "Waiting for the code", new: "Not set up", stopped: "Stopped" };
const when = (t: string | null) => (t ? new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "Never");
const Req = () => <span className="text-red-600" aria-hidden="true"> *</span>;

export function TabletsManager({ devices, people, units, kindUnits, pinRequired, canSetting }: { devices: Dev[]; people: Person[]; units: Unit[]; kindUnits: Record<string, string[]>; pinRequired: boolean; canSetting: boolean }) {
  const [msg, setMsg] = useState<{ error?: string; ok?: string } | null>(null);
  const [code, setCode] = useState<{ id: string; code: string; until: string } | null>(null);
  const [edit, setEdit] = useState<Dev | "new" | null>(null);
  const [kind, setKind] = useState("gate");
  const [pending, start] = useTransition();
  const run = (f: () => Promise<any>, after?: (r: any) => void) => start(async () => { const r = await f(); setMsg(r.error ? { error: r.error } : { ok: r.ok }); if (!r.error) after?.(r); });

  const form = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => saveTablet({ id: edit && edit !== "new" ? edit.id : null, name: String(f.get("name") ?? ""), kind: edit && edit !== "new" ? edit.kind : String(f.get("kind")),
      unit: f.get("unit") ? Number(f.get("unit")) : null, idle: Number(f.get("idle") || 5), pin: String(f.get("pin") ?? "") as any }), () => setEdit(null));
  };
  const k = edit && edit !== "new" ? edit.kind : kind;
  const unitOpts = units.filter((u) => (kindUnits[k] ?? []).includes(u.kind));

  return (
    <div className="space-y-4">
      {msg && <p role={msg.error ? "alert" : "status"} className={`text-[13.5px] ${msg.error ? "text-cx-bad" : "text-cx-text-2"}`}>{msg.error ?? msg.ok}</p>}
      {code && (
        <div className="rounded-md border-2 border-black bg-white p-4 text-black">
          <p className="text-[13px]">Type this code on the tablet at <span className="font-semibold">ops.campustwin.org/device</span>. It works once, for 10 minutes.</p>
          <p className="my-2 font-mono text-[40px] font-semibold tracking-[0.3em]">{code.code}</p>
          <button type="button" className={btnGhost} onClick={() => setCode(null)}>Done</button>
        </div>
      )}
      <Section title="Tablets" desc="Set the tablet to kiosk mode (Android: screen pinning) so staff cannot leave this page.">
        <div className="mb-3"><button type="button" className={btnPrimary} onClick={() => { setEdit("new"); setKind("gate"); }}>Add tablet</button></div>
        {edit && (
          <form onSubmit={form} className="mb-4 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
            <div><label className={labelCls} htmlFor="t-name">Name<Req /></label><input id="t-name" name="name" required maxLength={60} defaultValue={edit !== "new" ? edit.name : ""} placeholder="Main gate 1" className={inputCls} /></div>
            {edit === "new" && <div><label className={labelCls} htmlFor="t-kind">Used for<Req /></label>
              <select id="t-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>{TABLET_KINDS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></div>}
            <div><label className={labelCls} htmlFor="t-unit">Place</label>
              <select id="t-unit" name="unit" defaultValue={edit !== "new" ? edit.unit_id ?? "" : ""} className={inputCls}><option value="">Any place of this kind</option>{unitOpts.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
            <div><label className={labelCls} htmlFor="t-idle">Lock after (minutes)</label><input id="t-idle" name="idle" type="number" min={1} max={60} defaultValue={edit !== "new" ? edit.idle : 5} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="t-pin">PIN</label>
              <select id="t-pin" name="pin" defaultValue={edit !== "new" && edit.pin_required != null ? (edit.pin_required ? "yes" : "no") : ""} className={inputCls}><option value="">Same as the setting below</option><option value="yes">Ask for PIN</option><option value="no">Photo only</option></select></div>
            <div className="flex items-end gap-2"><button type="submit" disabled={pending} className={btnPrimary}>Save</button><button type="button" className={btnGhost} onClick={() => setEdit(null)}>Cancel</button></div>
          </form>
        )}
        {!devices.length ? <Empty>No tablets yet.</Empty> : (
          <Table head={[{ label: "Tablet" }, { label: "Place" }, { label: "State" }, { label: "Last used" }, { label: "Now" }, { label: "" }]}>
            {devices.map((d) => (
              <tr key={d.id}>
                <td className={td}><span className="font-medium text-cx-text">{d.name}</span> <span className="text-[12.5px] text-cx-muted">{kindLabel(d.kind)}</span></td>
                <td className={td}>{d.unit ?? "Any"}</td>
                <td className={td}>{STATE[d.state] ?? d.state}</td>
                <td className={td}>{when(d.last_used_at)}</td>
                <td className={td}>{d.now ?? ""}</td>
                <td className={`${td} text-right whitespace-nowrap`}>
                  <button type="button" className={btnGhost} disabled={pending} onClick={() => { setEdit(d); setKind(d.kind); }}>Edit</button>{" "}
                  <button type="button" className={btnGhost} disabled={pending} onClick={() => run(() => tabletCode(d.id), (r) => setCode({ id: d.id, code: r.code, until: r.expires }))}>{d.state === "active" || d.state === "stopped" ? "Set up again" : "Get code"}</button>{" "}
                  {d.state !== "stopped" && <button type="button" className={btnGhost} disabled={pending} onClick={() => { if (confirm(`Stop ${d.name}? It signs out at once.`)) run(() => stopTablet(d.id)); }}>Stop</button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      {canSetting && (
        <Section title="PIN on tablets" desc="When off, tapping the photo is enough. The action is still written under that person.">
          <div className="flex gap-2">
            <button type="button" className={pinRequired ? btnPrimary : btnGhost} disabled={pending} onClick={() => run(() => savePinSetting(true))}>Ask for PIN</button>
            <button type="button" className={!pinRequired ? btnPrimary : btnGhost} disabled={pending} onClick={() => run(() => savePinSetting(false))}>Photo only</button>
          </div>
        </Section>
      )}

      <Section flush title="Who may sign in on tablets" desc="Only people who work in a place (Units). The PIN is 4 numbers. 5 wrong tries lock it.">
        {!people.length ? <Empty>No staff have a place yet.</Empty> : (
          <Table head={[{ label: "Person" }, { label: "Place" }, { label: "State" }, { label: "PIN" }]}>
            {people.map((p) => <PersonRow key={p.staff_id} p={p} pending={pending} run={run} />)}
          </Table>
        )}
      </Section>
    </div>
  );
}

function PersonRow({ p, pending, run }: { p: Person; pending: boolean; run: (f: () => Promise<any>, after?: (r: any) => void) => void }) {
  const [pin, setPin] = useState("");
  const [months, setMonths] = useState("");
  const state = !p.enabled ? "Off" : p.locked ? "PIN locked" : p.expired ? "PIN expired" : p.has_pin ? "On" : "No PIN yet";
  return (
    <tr>
      <td className={td}>
        {p.photo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.photo} alt="" className="mr-2 inline-block h-8 w-8 rounded-full object-cover align-middle" /> : null}
        <span className="font-medium text-cx-text">{p.name}</span>{p.code ? <span className="ml-1 text-[12.5px] text-cx-muted">{p.code}</span> : null}
      </td>
      <td className={td}>{p.units ?? ""}</td>
      <td className={td}>{state}{p.has_login && !p.enabled ? <span className="block text-[12px] text-cx-muted">Has own login</span> : null}</td>
      <td className={`${td} whitespace-nowrap`}>
        {(!p.has_login || p.enabled) && (
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={`PIN for ${p.name}`} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="off" placeholder="4 numbers" maxLength={4} className={`${inputCls} w-28`} />
            <select aria-label="Change PIN every" value={months} onChange={(e) => setMonths(e.target.value)} className={`${inputCls} w-36`}><option value="">Never expires</option><option value="3">Every 3 months</option><option value="6">Every 6 months</option><option value="12">Every year</option></select>
            <button type="button" className={btnPrimary} disabled={pending || pin.length !== 4} onClick={() => run(() => savePerson({ staff: p.staff_id, enabled: true, pin, months: months ? Number(months) : null }), () => setPin(""))}>{p.enabled ? "Set PIN" : "Switch on"}</button>
            {p.enabled && <button type="button" className={btnGhost} disabled={pending} onClick={() => run(() => savePerson({ staff: p.staff_id, enabled: false, pin: "", months: null }))}>Switch off</button>}
          </div>
        )}
      </td>
    </tr>
  );
}
