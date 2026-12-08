"use client";
import { useState } from "react";
import { myDevices, renameDevice, signOutDevice, signOutOtherDevices } from "@/app/device/actions";
import type { DeviceRow } from "@/lib/auth/device";
import { plainCls } from "@/components/auth/shell";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function DevicesList({ initial }: { initial: DeviceRow[] }) {
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const go = (to: string) => window.location.assign(to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  async function refresh() { const r = await myDevices(); if (r.ok) setRows(r.devices); }
  async function save(id: string) {
    setBusy(true); setMsg(null);
    const r = await renameDevice(id, name);
    if (!r.ok) setMsg({ ok: false, text: r.error }); else { setEditing(null); await refresh(); }
    setBusy(false);
  }
  async function out(id: string) {
    setBusy(true); setMsg(null);
    const r = await signOutDevice(id);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); setBusy(false); return; }
    if (r.self) { go("/login"); return; }
    setMsg({ ok: true, text: "Signed out." }); await refresh(); setBusy(false);
  }
  async function outOthers() {
    setBusy(true); setMsg(null);
    const r = await signOutOtherDevices();
    setMsg(r.ok ? { ok: true, text: r.count ? `Signed out ${r.count} other ${r.count === 1 ? "session" : "sessions"}.` : "No other device was signed in." } : { ok: false, text: r.error });
    await refresh(); setBusy(false);
  }
  const btn = "rounded-md border border-cx-line-strong bg-white px-2.5 py-1 text-[12.5px] text-cx-text hover:bg-cx-raised disabled:opacity-60";
  return (
    <div className="mt-6 space-y-3">
      {msg && <p role="status" className={`rounded-md border px-3 py-2 text-[13px] ${msg.ok ? "border-cx-line-strong bg-white text-cx-text" : "border-cx-bad/25 bg-cx-bad/[0.06] text-cx-bad"}`}>{msg.text}</p>}
      {rows.length === 0 && <p className="text-[13px] text-cx-muted">No device is recorded yet.</p>}
      <ul className="divide-y divide-cx-line rounded-md border border-cx-line-strong bg-white">
        {rows.map((d) => (
          <li key={d.id} className="space-y-1 px-4 py-3 text-[13.5px]">
            <div className="flex flex-wrap items-center gap-2">
              {editing === d.id ? (
                <>
                  <input required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-cx-line-strong px-2 text-[13.5px]" />
                  <button type="button" className={btn} disabled={busy || name.trim().length < 2} onClick={() => save(d.id)}>Save</button>
                  <button type="button" className={btn} onClick={() => setEditing(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <span className="font-medium text-cx-text">{d.name ?? "Unnamed device"}</span>
                  {d.this && <span className="text-[12px] text-cx-muted">This device</span>}
                  <span className="flex-1" />
                  <button type="button" className={btn} onClick={() => { setEditing(d.id); setName(d.name ?? ""); }}>Rename</button>
                  <button type="button" className={btn} disabled={busy} onClick={() => out(d.id)}>{d.this ? "Sign out here" : "Sign out"}</button>
                </>
              )}
            </div>
            <p className="text-[12.5px] text-cx-muted">{[d.browser, d.os].filter(Boolean).join(" on ") || "Unknown browser"}{d.ip ? ` IP ${d.ip}` : ""}{d.city ? ` ${d.city}${d.region ? `, ${d.region}` : ""}` : ""}</p>
            <p className="text-[12.5px] text-cx-muted">First seen {when(d.first_seen)} last seen {when(d.last_seen)}</p>
          </li>
        ))}
      </ul>
      {rows.length > 1 && <button type="button" className={plainCls} disabled={busy} onClick={outOthers}>Sign out all other devices</button>}
      <button type="button" className={plainCls} onClick={() => go("/dashboard")}>Back</button>
    </div>
  );
}
