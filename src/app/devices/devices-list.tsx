"use client";
import { useState } from "react";
import { myDevices, renameDevice, signOutDevice, signOutOtherDevices } from "@/app/device/actions";
import type { DeviceRow } from "@/lib/auth/device";

// exact time, to the second (IST)
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return "Active now";
  if (m < 60) return `Used ${m} minutes ago`;
  const h = Math.round(m / 60); if (h < 24) return `Used ${h} ${h === 1 ? "hour" : "hours"} ago`;
  const d = Math.round(h / 24); return d < 30 ? `Used ${d} ${d === 1 ? "day" : "days"} ago` : `Last used ${when(iso).split(",")[0]}`;
}

// What the device is, from its system: a phone, a tablet or a computer, and a plain name for it ("Android phone", "Windows computer").
type Kind = "phone" | "tablet" | "computer";
function kindOf(os: string | null): { kind: Kind; label: string } {
  const o = (os ?? "").toLowerCase();
  if (/ipad/.test(o)) return { kind: "tablet", label: "iPad" };
  if (/iphone|ios/.test(o)) return { kind: "phone", label: "iPhone" };
  if (/android/.test(o)) return { kind: "phone", label: "Android phone" };
  if (/mac/.test(o)) return { kind: "computer", label: "Mac" };
  if (/windows/.test(o)) return { kind: "computer", label: "Windows computer" };
  if (/chrome ?os|cros/.test(o)) return { kind: "computer", label: "Chromebook" };
  if (/linux/.test(o)) return { kind: "computer", label: "Linux computer" };
  return { kind: "computer", label: "Computer" };
}

// Our own drawings of the three kinds (no makers' logos): a dark frame and a sky screen; "this device" shows a green dot.
function DevicePicture({ kind, here }: { kind: Kind; here: boolean }) {
  const screen = "#cfe6ff", frame = "#17181b";
  return (
    <span className="relative grid h-[72px] w-[84px] shrink-0 place-items-center rounded-[10px] bg-white" aria-hidden>
      {kind === "phone" ? (
        <svg width="34" height="58" viewBox="0 0 34 58"><rect x="1.5" y="1.5" width="31" height="55" rx="7" fill={screen} stroke={frame} strokeWidth="3" /><rect x="12" y="5.5" width="10" height="3" rx="1.5" fill={frame} /><rect x="12" y="50" width="10" height="2.4" rx="1.2" fill={frame} /></svg>
      ) : kind === "tablet" ? (
        <svg width="50" height="62" viewBox="0 0 50 62"><rect x="1.5" y="1.5" width="47" height="59" rx="6" fill={screen} stroke={frame} strokeWidth="3" /><circle cx="25" cy="55" r="1.8" fill={frame} /></svg>
      ) : (
        <svg width="68" height="48" viewBox="0 0 68 48"><rect x="9" y="2" width="50" height="34" rx="3.5" fill={screen} stroke={frame} strokeWidth="3" /><path d="M2 41h64l-3 5H5z" fill={frame} /><rect x="29" y="41" width="10" height="2" rx="1" fill="#5c5e63" /></svg>
      )}
      {here && <i className="absolute right-1.5 top-1.5 h-3 w-3 rounded-full border-2 border-white bg-[#34c759]" />}
    </span>
  );
}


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
  const here = rows.filter((d) => d.this), others = rows.filter((d) => !d.this);
  const action = "inline-flex h-10 items-center justify-center rounded-[8px] border border-[#17181b] bg-white px-4 text-[14px] font-semibold text-[#17181b] transition-colors hover:bg-[#f4f4f4] disabled:cursor-wait";
  const card = (d: DeviceRow) => {
    const k = kindOf(d.os);
    return (
      <li key={d.id} className="flex flex-wrap items-center gap-4 rounded-[12px] bg-[#f4f4f4] p-4">
        <DevicePicture kind={k.kind} here={d.this} />
        <div className="min-w-0 flex-1">
          {editing === d.id ? (
            <div className="flex flex-wrap items-center gap-2">
              <input required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} aria-label="Device name" className="h-10 min-w-0 flex-1 rounded-[8px] bg-white px-3 text-[15px] outline-none focus:outline-2 focus:outline-[#17181b]" />
              <button type="button" className={action} disabled={busy || name.trim().length < 2} onClick={() => save(d.id)}>Save</button>
              <button type="button" className={action} onClick={() => setEditing(null)}>Cancel</button>
            </div>
          ) : (
            <p className="flex flex-wrap items-center gap-x-2 text-[16px] font-semibold">{d.name ?? k.label}{d.this && <span className="text-[13px] font-semibold text-[#1f8f3a]">This device</span>}</p>
          )}
          <p className="mt-0.5 text-[14px]">{[d.name ? k.label : null, d.browser].filter(Boolean).join(" · ") || "Unknown browser"}{d.city ? ` · ${d.city}${d.region ? `, ${d.region}` : ""}` : ""}</p>
          <p className="mt-0.5 text-[14px] font-medium">{d.this ? "Active now" : ago(d.last_seen)}</p>
          <details className="mt-1 text-[13px]"><summary className="cursor-pointer font-semibold underline underline-offset-[3px]">Details</summary>
            <p className="mt-1">First signed in {when(d.first_seen)}</p><p>Last used {when(d.last_seen)}</p>{d.ip && <p>IP address {d.ip}</p>}
          </details>
        </div>
        {editing !== d.id && (
          <div className="flex gap-2">
            <button type="button" className={action} onClick={() => { setEditing(d.id); setName(d.name ?? ""); }}>Rename</button>
            <button type="button" className={`${action} border-[#c90000] text-[#c90000] hover:bg-[#fff0f0]`} disabled={busy} onClick={() => out(d.id)}>{d.this ? "Sign out here" : "Sign out"}</button>
          </div>
        )}
      </li>
    );
  };
  return (
    <div className="mt-6 space-y-6">
      {msg && <p role="status" className={`rounded-[8px] px-4 py-3 text-[14px] font-medium ${msg.ok ? "bg-[#e9f9ee] text-[#17181b]" : "bg-[#ffe8e8] text-[#b00012]"}`}>{msg.text}</p>}
      {rows.length === 0 && <p className="text-[14px]">No device is recorded yet.</p>}
      {here.length > 0 && <section><h2 className="mb-3 text-[17px] font-semibold">This device</h2><ul className="grid gap-3">{here.map(card)}</ul></section>}
      {others.length > 0 && (
        <section>
          <div className="mb-3 flex flex-wrap items-center gap-3"><h2 className="mr-auto text-[17px] font-semibold">Other devices <span className="font-normal">{others.length}</span></h2>
            <button type="button" className={`${action} border-[#c90000] text-[#c90000] hover:bg-[#fff0f0]`} disabled={busy} onClick={outOthers}>Sign out all other devices</button></div>
          <ul className="grid gap-3">{others.map(card)}</ul>
        </section>
      )}
      <button type="button" className={action} onClick={() => go("/dashboard")}>Back</button>
    </div>
  );
}
