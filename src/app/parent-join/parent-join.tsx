"use client";
import { useState } from "react";
import { inputCls, plainCls, primaryCls } from "@/components/auth/shell";
import { joinSignedIn, joinWithPassword, lookupCode } from "./actions";

type Found = { code: string; school: string; child: string; slug: string };

export function ParentJoin({ initial, signedIn, signedInEmail }: { initial: string; signedIn: boolean; signedInEmail: string }) {
  const [raw, setRaw] = useState(initial);
  const [found, setFound] = useState<Found | null>(null);
  const [mode, setMode] = useState<"choose" | "password">("choose");
  const [f, setF] = useState({ name: "", relation: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  async function check(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true); setError(null);
    const r = await lookupCode(raw);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setFound(r);
  }
  async function addToMine() {
    if (!found) return;
    setBusy(true); setError(null);
    const r = await joinSignedIn(found.code);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setJoined(true);
  }
  function provider(p: "google" | "microsoft") {
    if (!found) return;
    window.location.assign(`/auth/${p}/start?parent=${encodeURIComponent(found.code)}&next=${encodeURIComponent("/dashboard")}`); // eslint-disable-line @next/next/no-location-assign-relative-destination -- a route handler
  }
  async function withPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!found) return;
    setBusy(true); setError(null);
    const r = await joinWithPassword({ code: found.code, ...f });
    if (!r.ok) { setBusy(false); setError(r.error); return; }
    window.location.assign(r.to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  }

  if (joined) {
    return (
      <div className="mt-6 space-y-3">
        <p className="text-[14px] text-cx-text">You are now linked to {found?.child} at {found?.school}.</p>
        <a href="/dashboard" className={primaryCls}>Open CampusTwin</a>
      </div>
    );
  }

  if (!found) {
    return (
      <form onSubmit={check} className="mt-6 space-y-2">
        <input value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="ABCD-EFGH-JKMN" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          className={`${inputCls} font-mono tracking-wider`} aria-label="Parent code" />
        {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
        <button type="submit" className={primaryCls} disabled={busy || raw.replace(/[^0-9a-z]/gi, "").length < 12}>{busy ? "Checking…" : "Continue"}</button>
      </form>
    );
  }

  return (
    <div className="mt-6">
      <p className="rounded-md border border-cx-line-strong bg-white px-3 py-2 text-[14px] text-cx-text">
        {found.school}: parent sign-up for <span className="font-semibold">{found.child}</span>
      </p>
      {mode === "choose" ? (
        <div className="mt-4 space-y-2">
          {signedIn && (
            <>
              <button type="button" className={primaryCls} disabled={busy} onClick={addToMine}>{busy ? "Adding…" : `Add ${found.child} to my account`}</button>
              <p className="pb-2 text-[12.5px] text-cx-muted">Signed in as {signedInEmail}. Or use another way below.</p>
            </>
          )}
          <button type="button" className={plainCls} disabled={busy} onClick={() => provider("google")}>Continue with Google</button>
          <button type="button" className={plainCls} disabled={busy} onClick={() => provider("microsoft")}>Continue with Microsoft</button>
          <button type="button" className={plainCls} disabled={busy} onClick={() => setMode("password")}>Use a password</button>
          <p className="pt-1 text-[12.5px] leading-5 text-cx-muted">Google or Microsoft is quickest. With a password you also set up a fingerprint or authenticator app as your second step.</p>
        </div>
      ) : (
        <form onSubmit={withPassword} className="mt-4 space-y-2">
          <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Your full name" autoComplete="name" className={inputCls} />
          <input value={f.relation} onChange={(e) => setF({ ...f, relation: e.target.value })} placeholder="Relation (Mother, Father, Guardian)" className={inputCls} />
          <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="Mobile number (optional)" autoComplete="tel" className={inputCls} />
          <input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="Your email (you sign in with it)" autoComplete="email" className={inputCls} />
          <p className="text-[12.5px] leading-5 text-cx-muted">Next you choose your password, then sign in and set up your second step.</p>
          {error && <p role="alert" className="text-[13px] text-cx-bad">{error}</p>}
          <button type="submit" className={primaryCls} disabled={busy}>{busy ? "Working…" : "Continue"}</button>
          <button type="button" className="w-full text-[13px] text-cx-muted underline" onClick={() => { setMode("choose"); setError(null); }}>Back</button>
        </form>
      )}
      {mode === "choose" && error && <p role="alert" className="mt-3 text-[13px] text-cx-bad">{error}</p>}
    </div>
  );
}
