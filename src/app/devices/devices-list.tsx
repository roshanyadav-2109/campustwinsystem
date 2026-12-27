"use client";
// "My devices", in the manner of Apple's account page (owner, 28 Dec 2026): this device large at the top, the others in one quiet
// list, and a card for each with where it is, when it was used, Rename and Sign out. A place is shown, never an address.
import { useEffect, useRef, useState } from "react";
import { myDevices, renameDevice, signOutDevice, signOutOtherDevices } from "@/app/device/actions";
import type { MyDevice } from "@/lib/auth/device";
import "./devices.css";

const FIRST = 8; // rows before "Show more"
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return "Now";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  const d = Math.round(h / 24); return d < 30 ? `${d} ${d === 1 ? "day" : "days"} ago` : when(iso).split(",")[0];
}

// What the device is, from its system and (Android Chrome only) its model code: "Samsung phone, SM-S911B", "iPhone", "Windows computer".
type Kind = "phone" | "computer";
const MAKERS: [RegExp, string][] = [[/^SM-|^GT-|^Galaxy/i, "Samsung"], [/^Pixel/i, "Google Pixel"], [/^RMX/i, "realme"], [/^CPH/i, "OPPO"], [/^(IN|LE|KB|NE|PH|CPH25|CPH26)\d/i, "OnePlus"],
  [/^V2\d{3}|^I2\d{3}|^vivo/i, "vivo"], [/^M2\d{3}|^2\d{3}[A-Z0-9]{4,}|^Redmi|^POCO|^Mi /i, "Xiaomi"], [/^moto|^XT\d/i, "Motorola"], [/^Nokia|^TA-\d/i, "Nokia"], [/^A\d{3}|^Nothing/i, "Nothing"]];
function kindOf(os: string | null): { kind: Kind; label: string } {
  const o = os ?? "", model = /·\s*(.+)$/.exec(o)?.[1]?.trim() ?? null, low = o.toLowerCase();
  if (/ipad/.test(low)) return { kind: "phone", label: "iPad" };
  if (/iphone|ios/.test(low)) return { kind: "phone", label: "iPhone" };
  if (/android/.test(low)) {
    const maker = model ? MAKERS.find(([re]) => re.test(model))?.[1] : undefined;
    return { kind: "phone", label: model ? `${maker ? `${maker} phone` : "Android phone"}, ${model}` : "Android phone" };
  }
  if (/mac/.test(low)) return { kind: "computer", label: "Mac" };
  if (/windows/.test(low)) return { kind: "computer", label: "Windows computer" };
  if (/chrome ?os|cros/.test(low)) return { kind: "computer", label: "Chromebook" };
  if (/linux/.test(low)) return { kind: "computer", label: "Linux computer" };
  return { kind: "computer", label: "Computer" };
}

// One picture per kind (owner, 25 Dec 2026): every phone is drawn as an iPhone, every computer as a MacBook, in our own drawing
// (no maker's logo); the real make and model are written beside it.
function DevicePicture({ kind, id }: { kind: Kind; /** names the colours of this drawing: one page holds many */ id: string }) {
  return (
    <span className="dv-pic" data-kind={kind} aria-hidden>
      {kind === "phone" ? (
        <svg viewBox="0 0 44 88">
          <defs>
            <linearGradient id={`dv-ti-${id}`} x1="0" x2="1"><stop offset="0" stopColor="#8e9196" /><stop offset=".5" stopColor="#d9dbde" /><stop offset="1" stopColor="#7c7f84" /></linearGradient>
            <linearGradient id={`dv-sc-${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff9a62" /><stop offset=".45" stopColor="#ff5f8f" /><stop offset="1" stopColor="#5b6cff" /></linearGradient>
          </defs>
          <rect x="0.5" y="21" width="1.6" height="8" rx=".8" fill="#6d7075" /><rect x="0.5" y="32" width="1.6" height="12" rx=".8" fill="#6d7075" /><rect x="41.9" y="27" width="1.6" height="15" rx=".8" fill="#6d7075" />
          <rect x="1.6" y="1" width="40.8" height="86" rx="8.5" fill={`url(#dv-ti-${id})`} />
          <rect x="3.2" y="2.6" width="37.6" height="82.8" rx="7.2" fill="#0d0e10" />
          <rect x="4.8" y="4.2" width="34.4" height="79.6" rx="5.8" fill={`url(#dv-sc-${id})`} />
          <rect x="16" y="6.6" width="12" height="3.6" rx="1.8" fill="#0d0e10" />
          <rect x="15" y="79.4" width="14" height="1.3" rx=".65" fill="#ffffff" opacity=".85" />
        </svg>
      ) : (
        <svg viewBox="0 0 96 62">
          <defs>
            <linearGradient id={`dv-al-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e4e6e9" /><stop offset="1" stopColor="#b9bcc1" /></linearGradient>
            <linearGradient id={`dv-sc2-${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4f7dff" /><stop offset=".55" stopColor="#8a5cff" /><stop offset="1" stopColor="#ff7aa8" /></linearGradient>
          </defs>
          <rect x="12" y="1" width="72" height="50" rx="4" fill={`url(#dv-al-${id})`} />
          <rect x="13.6" y="2.6" width="68.8" height="46.8" rx="3" fill="#0d0e10" />
          <rect x="15.6" y="4.6" width="64.8" height="42.8" rx="1.6" fill={`url(#dv-sc2-${id})`} />
          <rect x="44" y="2.6" width="8" height="2.6" rx="1.2" fill="#0d0e10" />
          <path d="M3 52h90c0 3.6-3 6-6.6 6H9.6C6 58 3 55.6 3 52z" fill={`url(#dv-al-${id})`} />
          <path d="M40 52h16c0 1.3-1 2-2.2 2H42.2C41 54 40 53.3 40 52z" fill="#9a9da2" />
        </svg>
      )}
    </span>
  );
}

type Ask = { d: MyDevice } | "all" | null;

export function DevicesList({ initial, email }: { initial: MyDevice[]; email: string }) {
  const [rows, setRows] = useState(initial);
  const [ask, setAsk] = useState<Ask>(null);
  const [name, setName] = useState<string | null>(null); // the new name while it is being typed
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(FIRST);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current; if (!el) return; if (ask && !el.open) el.showModal(); if (!ask && el.open) el.close(); }, [ask]);
  const go = (to: string) => window.location.assign(to);
  const open = (a: Ask) => { setMsg(null); setName(null); setAsk(a); };
  const run = async (fn: () => Promise<{ text: string } | { error: string } | null>) => {
    setBusy(true); setMsg(null);
    const r = await fn().catch(() => ({ error: "That did not go through. Check your connection and try again." }));
    if (r && "error" in r) setMsg({ ok: false, text: r.error });
    else if (r) { const now = await myDevices().catch(() => null); if (now?.ok) setRows(now.devices); setAsk(null); setName(null); setMsg({ ok: true, text: r.text }); }
    setBusy(false);
  };
  const save = (d: MyDevice) => run(async () => { const r = await renameDevice(d.id, name ?? ""); return r.ok ? { text: "Name saved" } : r; });
  const out = (d: MyDevice) => run(async () => { const r = await signOutDevice(d.id); if (!r.ok) return r; if (r.self) { go("/login"); return null; } return { text: "Signed out. It closes on that device within 10 minutes." }; });
  const outOthers = () => run(async () => { const r = await signOutOtherDevices(); return r.ok ? { text: "All other devices are signed out. They close within 10 minutes." } : r; });

  const here = rows.find((d) => d.this), others = rows.filter((d) => !d.this);
  const title = (d: MyDevice) => d.name ?? kindOf(d.os).label;
  const what = (d: MyDevice) => (d.name ? kindOf(d.os).label : d.browser ?? "Browser not known");
  const one = ask && ask !== "all" ? ask.d : null;
  const said = msg && <p role={msg.ok ? "status" : "alert"} className="dv-said" data-ok={msg.ok ? "" : undefined}>{msg.text}</p>;
  return (
    <div className="dv">
      <button type="button" className="dv-back" onClick={() => go("/dashboard")}><svg width="9" height="15" viewBox="0 0 9 15" aria-hidden><path d="M7.5 1.5l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>Back</button>
      <h1>My devices</h1>
      <p className="dv-mail">{email}</p>
      {!ask && said}
      {here && (
        <section className="dv-here" aria-label="This device">
          <DevicePicture kind={kindOf(here.os).kind} id="here" />
          <h2>{title(here)}</h2>
          <p>{what(here)}</p>
          {here.place && <p>Near {here.place}</p>}
          <p className="dv-on"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><circle cx="9" cy="9" r="9" fill="#1f9d55" /><path d="M5.2 9.3l2.6 2.6 5-5.4" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>This device</p>
          <button type="button" className="dv-btn" onClick={() => open({ d: here })}>Details</button>
        </section>
      )}
      {others.length > 0 && (
        <section aria-label="Other devices">
          <h2 className="dv-h">Other devices</h2>
          <ul className="dv-list">
            {others.slice(0, shown).map((d) => (
              <li key={d.id}>
                <button type="button" className="dv-row" onClick={() => open({ d })}>
                  <DevicePicture kind={kindOf(d.os).kind} id={d.id} />
                  <span className="dv-who"><b>{title(d)}</b><span>{what(d)}</span>{d.place && <span>Near {d.place}</span>}</span>
                  <span className="dv-when">{ago(d.last_seen)}</span>
                  <svg className="dv-go" width="8" height="14" viewBox="0 0 8 14" aria-hidden><path d="M1.5 1.5L7 7l-5.500 5.500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </li>
            ))}
          </ul>
          <div className="dv-end">
            <button type="button" className="dv-btn" data-red="" onClick={() => open("all")}>Sign out all other devices</button>
            {others.length > shown && <button type="button" className="dv-btn" onClick={() => setShown((n) => n + 20)}>Show more</button>}
          </div>
        </section>
      )}
      <dialog ref={box} className="dv-card" aria-label={one ? title(one) : "Sign out all other devices"} onClose={() => setAsk(null)} onClick={(e) => { if (e.target === e.currentTarget && !busy) setAsk(null); }}>
        {one && (
          <div>
            <button type="button" className="dv-x" aria-label="Close" onClick={() => setAsk(null)}><svg width="13" height="13" viewBox="0 0 13 13" aria-hidden><path d="M1.500 1.500l10 10m0-10l-10 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>
            <DevicePicture kind={kindOf(one.os).kind} id="card" />
            {name === null ? <h2>{title(one)}</h2> : (
              <form noValidate className="dv-name" onSubmit={(e) => { e.preventDefault(); void save(one); }}>
                <input autoFocus required maxLength={60} value={name} aria-label="Device name" onChange={(e) => setName(e.target.value)} />
                <button type="submit" className="dv-btn" data-main="" disabled={busy || name.trim().length < 2}>Save</button>
              </form>
            )}
            {said}
            <dl>
              {([["Device", kindOf(one.os).label], ["Browser", one.browser], ["Place", one.place ? `Near ${one.place}` : "Not known yet"], ["Last used", one.this ? "Now" : when(one.last_seen)], ["First used", when(one.first_seen)]] as const)
                .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
            <div className="dv-do">
              {name === null ? <button type="button" className="dv-btn" disabled={busy} onClick={() => setName(one.name ?? "")}>Rename</button> : <button type="button" className="dv-btn" disabled={busy} onClick={() => setName(null)}>Cancel</button>}
              <button type="button" className="dv-btn" data-red="" disabled={busy} onClick={() => void out(one)}>{one.this ? "Sign out here" : "Sign out"}</button>
            </div>
          </div>
        )}
        {ask === "all" && (
          <div>
            <h2>Sign out all other devices?</h2>
            <p className="dv-ask">Only this device stays signed in.</p>
            {said}
            <div className="dv-do">
              <button type="button" className="dv-btn" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
              <button type="button" className="dv-btn" data-main="" disabled={busy} onClick={() => void outOthers()}>Sign out all</button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
