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

// What the device is, from its system and (Android Chrome only) its model code: "Samsung phone · SM-S911B", "iPhone", "Windows computer".
type Kind = "phone" | "computer";
const MAKERS: [RegExp, string][] = [[/^SM-|^GT-|^Galaxy/i, "Samsung"], [/^Pixel/i, "Google Pixel"], [/^RMX/i, "realme"], [/^CPH/i, "OPPO"], [/^(IN|LE|KB|NE|PH|CPH25|CPH26)\d/i, "OnePlus"],
  [/^V2\d{3}|^I2\d{3}|^vivo/i, "vivo"], [/^M2\d{3}|^2\d{3}[A-Z0-9]{4,}|^Redmi|^POCO|^Mi /i, "Xiaomi"], [/^moto|^XT\d/i, "Motorola"], [/^Nokia|^TA-\d/i, "Nokia"], [/^A\d{3}|^Nothing/i, "Nothing"]];
function kindOf(os: string | null): { kind: Kind; label: string } {
  const o = os ?? "", model = /·\s*(.+)$/.exec(o)?.[1]?.trim() ?? null, low = o.toLowerCase();
  if (/ipad/.test(low)) return { kind: "phone", label: "iPad" };
  if (/iphone|ios/.test(low)) return { kind: "phone", label: "iPhone" };
  if (/android/.test(low)) {
    const maker = model ? MAKERS.find(([re]) => re.test(model))?.[1] : undefined;
    return { kind: "phone", label: model ? `${maker ? `${maker} phone` : "Android phone"} · ${model}` : "Android phone" };
  }
  if (/mac/.test(low)) return { kind: "computer", label: "Mac" };
  if (/windows/.test(low)) return { kind: "computer", label: "Windows computer" };
  if (/chrome ?os|cros/.test(low)) return { kind: "computer", label: "Chromebook" };
  if (/linux/.test(low)) return { kind: "computer", label: "Linux computer" };
  return { kind: "computer", label: "Computer" };
}

// One picture per kind (owner, 25 Dec 2026): every phone is drawn as an iPhone, every computer as a MacBook, in our own drawing
// (no maker's logo); the real make and model are written beside it. "This device" carries a green dot.
function DevicePicture({ kind, here }: { kind: Kind; here: boolean }) {
  return (
    <span className="relative grid h-[96px] w-[112px] shrink-0 place-items-center rounded-[12px] bg-white" aria-hidden>
      {kind === "phone" ? (
        <svg width="44" height="88" viewBox="0 0 44 88">
          <defs>
            <linearGradient id="dv-ti" x1="0" x2="1"><stop offset="0" stopColor="#8e9196" /><stop offset=".5" stopColor="#d9dbde" /><stop offset="1" stopColor="#7c7f84" /></linearGradient>
            <linearGradient id="dv-sc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff9a62" /><stop offset=".45" stopColor="#ff5f8f" /><stop offset="1" stopColor="#5b6cff" /></linearGradient>
          </defs>
          <rect x="0.5" y="21" width="1.6" height="8" rx=".8" fill="#6d7075" /><rect x="0.5" y="32" width="1.6" height="12" rx=".8" fill="#6d7075" /><rect x="41.9" y="27" width="1.6" height="15" rx=".8" fill="#6d7075" />
          <rect x="1.6" y="1" width="40.8" height="86" rx="8.5" fill="url(#dv-ti)" />
          <rect x="3.2" y="2.6" width="37.6" height="82.8" rx="7.2" fill="#0d0e10" />
          <rect x="4.8" y="4.2" width="34.4" height="79.6" rx="5.8" fill="url(#dv-sc)" />
          <rect x="16" y="6.6" width="12" height="3.6" rx="1.8" fill="#0d0e10" />
          <rect x="15" y="79.4" width="14" height="1.3" rx=".65" fill="#ffffff" opacity=".85" />
        </svg>
      ) : (
        <svg width="96" height="62" viewBox="0 0 96 62">
          <defs>
            <linearGradient id="dv-al" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e4e6e9" /><stop offset="1" stopColor="#b9bcc1" /></linearGradient>
            <linearGradient id="dv-sc2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4f7dff" /><stop offset=".55" stopColor="#8a5cff" /><stop offset="1" stopColor="#ff7aa8" /></linearGradient>
          </defs>
          <rect x="12" y="1" width="72" height="50" rx="4" fill="url(#dv-al)" />
          <rect x="13.6" y="2.6" width="68.8" height="46.8" rx="3" fill="#0d0e10" />
          <rect x="15.6" y="4.6" width="64.8" height="42.8" rx="1.6" fill="url(#dv-sc2)" />
          <rect x="44" y="2.6" width="8" height="2.6" rx="1.2" fill="#0d0e10" />
          <path d="M3 52h90c0 3.6-3 6-6.6 6H9.6C6 58 3 55.6 3 52z" fill="url(#dv-al)" />
          <path d="M40 52h16c0 1.3-1 2-2.2 2H42.2C41 54 40 53.3 40 52z" fill="#9a9da2" />
        </svg>
      )}
      {here && <i className="absolute right-2 top-2 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#34c759]" />}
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
