"use client";
import { useState, useTransition } from "react";
import { enrolTablet, tabletSignIn } from "./actions";

export type Person = { id: number; first: string; photo: string | null; ready: boolean; locked: boolean; expired: boolean; no_pin: boolean };
type Screen = { device: { name: string; pin_required: boolean }; school: { name: string; colour: string | null; logo_url: string | null }; people: Person[] } | null;

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "clear"];

// A big number pad: no keyboard. `len` numbers, then onDone.
function Pad({ len, onDone, busy, error, title, onCancel }: { len: number; onDone: (v: string) => void; busy: boolean; error: string | null; title: string; onCancel?: () => void }) {
  const [v, setV] = useState("");
  const press = (k: string) => {
    if (busy) return;
    if (k === "back") return setV((x) => x.slice(0, -1));
    if (k === "clear") return setV("");
    const n = (v + k).slice(0, len);
    setV(n);
    if (n.length === len) { onDone(n); setTimeout(() => setV(""), 400); }
  };
  return (
    <div className="mx-auto w-full max-w-sm text-center">
      <p className="mb-4 text-[22px] font-semibold">{title}</p>
      <div className="mb-3 flex justify-center gap-3" aria-label={`${v.length} of ${len} numbers`}>
        {Array.from({ length: len }, (_, i) => <span key={i} className={`h-5 w-5 rounded-full border-2 border-black ${i < v.length ? "bg-black" : "bg-white"}`} />)}
      </div>
      <p role="alert" className="mb-3 min-h-[26px] text-[17px] font-medium text-red-700">{error ?? ""}</p>
      <div className="grid grid-cols-3 gap-3">
        {KEYS.map((k) => (
          <button key={k} type="button" disabled={busy} onClick={() => press(k)} aria-label={k === "back" ? "Delete" : k === "clear" ? "Clear" : k}
            className="flex h-20 items-center justify-center rounded-2xl border-2 border-black bg-white text-[34px] font-semibold active:bg-black active:text-white disabled:opacity-50">
            {k === "back" ? <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 5H9l-6 7 6 7h12z" /><path d="m13 9 4 6M17 9l-4 6" /></svg>
              : k === "clear" ? <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg> : k}
          </button>
        ))}
      </div>
      {onCancel && <button type="button" onClick={onCancel} className="mt-5 h-14 w-full rounded-2xl border-2 border-black text-[20px] font-semibold">Back</button>}
    </div>
  );
}

function Face({ p, size }: { p: Person; size: number }) {
  const s = { width: size, height: size };
  // eslint-disable-next-line @next/next/no-img-element
  return p.photo ? <img src={p.photo} alt="" style={s} className="rounded-full object-cover" />
    : <span style={{ ...s, fontSize: size / 2 }} className="flex items-center justify-center rounded-full bg-neutral-200 font-semibold">{p.first.slice(0, 1).toUpperCase()}</span>;
}

export function TabletScreen({ screen, locked }: { screen: Screen; locked: boolean }) {
  const [pick, setPick] = useState<Person | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const go = (r: { error?: string; go?: string }) => { if (r.go) window.location.assign(r.go); else setErr(r.error ?? null); };

  // 1. not set up: the office's code, typed once
  if (!screen) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center bg-white p-6 text-black">
        <Pad len={6} busy={busy} error={err} title="Type the code from the office" onDone={(c) => { setErr(null); start(async () => go(await enrolTablet(c))); }} />
      </main>
    );
  }
  const { people, device, school } = screen;
  // 3. the 4 numbers
  if (pick && device.pin_required) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-white p-6 text-black">
        <Face p={pick} size={120} />
        <Pad len={4} busy={busy} error={err} title={`${pick.first}, type your PIN`} onCancel={() => { setPick(null); setErr(null); }}
          onDone={(n) => { setErr(null); start(async () => go(await tabletSignIn(pick.id, n))); }} />
      </main>
    );
  }
  // 2. the tiles
  return (
    <main className="min-h-dvh bg-white p-6 text-black">
      <header className="mb-6 text-center">
        <p className="text-[18px] text-neutral-600">{school.name}</p>
        <h1 className="text-[34px] font-semibold leading-tight">{device.name}</h1>
        <p className="mt-2 text-[22px]">Tap your photo</p>
        {locked && <p className="mt-1 text-[16px] text-neutral-600">Screen was locked.</p>}
        {err && <p role="alert" className="mt-2 text-[17px] font-medium text-red-700">{err}</p>}
      </header>
      {!people.length ? <p className="text-center text-[20px]">No one is set up here yet. Ask the office.</p> : (
        <ul className="mx-auto grid max-w-4xl grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
          {people.map((p) => (
            <li key={p.id}>
              <button type="button" disabled={busy || !p.ready} onClick={() => { setErr(null); if (device.pin_required) setPick(p); else start(async () => go(await tabletSignIn(p.id, null))); }}
                className="flex w-full flex-col items-center gap-3 rounded-3xl border-2 border-black p-5 active:bg-neutral-100 disabled:opacity-40">
                <Face p={p} size={132} />
                <span className="text-[28px] font-semibold leading-none">{p.first}</span>
                {!p.ready && <span className="text-[15px]">{p.locked ? "PIN locked" : p.expired ? "PIN expired" : p.no_pin ? "No PIN yet" : ""}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
