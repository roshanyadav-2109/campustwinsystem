"use client";
/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useT } from "@/i18n/provider";
import { SchoolEmblem } from "@/components/brand";
import type { Brand } from "@/lib/brand-server";
import { passwordSignIn, pinSignIn } from "@/app/two-step/actions";
import { fingerprintSignIn } from "@/components/auth/fingerprint-sign-in";
import { GoogleMark, MicrosoftMark, TouchIdMark, WAY, WAY_MARK, ZohoMark } from "@/components/auth/marks";
import { PinBoxes } from "@/components/auth/pin-boxes";
import { pinKnown } from "@/app/pin/actions";



// What went wrong, in plain words. `office` is who adds people: "school office", "institution's office", or, on the
// console, the CampusTwin team.
function errorText(code: string, office: string, owner: boolean): string | null {
  // the hand-back from our sign-in address to the institution's own address (0901) failed or came too late
  if (code === "handoff") return "That sign-in took too long or was opened in another browser. Try again.";
  if (code === "own_address") return "Sign-in isn't ready on this address yet. Use your institution's campustwin.org address for now.";
  // a new browser after a right PIN could not be confirmed with Google / Microsoft (1062)
  if (/_device_unconfirmed$/.test(code)) return "We couldn't confirm this device. Ask your office for help.";
  const [p, ...rest] = code.split("_");
  const kind = rest.join("_");
  const who = p === "google" ? "Google" : p === "microsoft" ? "Microsoft" : null;
  if (!who) return null;
  const notHere = owner ? "This account doesn't have console access. Ask the CampusTwin team." : null;
  switch (kind) {
    case "not_registered": return notHere ?? `This ${who} account isn't registered here. Ask your ${office} to add your email.`;
    case "other_login": return notHere ?? `Your record is linked to a different login. Ask your ${office}.`;
    case "ambiguous": return notHere ?? `This email is on more than one record. Ask your ${office}.`;
    case "expired": return "That sign-in took too long or was opened in another browser. Try again.";
    case "failed": return `${who} sign-in didn't go through. Try again.`;
    case "cancelled": return `${who} sign-in was cancelled.`;
    case "unverified": return `Microsoft didn't confirm this account's email. Ask your IT team, or sign in another way.`;
    case "off": return `${who} sign-in isn't set up yet.`;
    case "parent_used": return "That parent code has already been used. Ask the office for a new one.";
    case "parent_expired": return "That parent code has expired. Ask the office for a new one.";
    case "parent_revoked": return "That parent code was cancelled. Ask the office for a new one.";
    case "parent_throttled": return "Too many wrong parent codes from this connection. Try again in an hour.";
    case "parent_invalid": return "That parent code didn't work. Check it, or ask the office for a new one.";
    default: return null;
  }
}

function Spinner() {
  return <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-cx-line-strong border-t-cx-text" />;
}


export type LoginKind = "company" | "campus" | "own";
const PRODUCTS: [string, string][] = [["console", "Console"], ["finance", "Finance"], ["hrms", "HR"], ["desk", "Desk"], ["ops", "Operations"], ["alumni", "Alumni"], ["placement", "Placement"]];



const FIELD = "h-10 w-full rounded-[8px] border-[1.5px] border-[#17181b] bg-white px-3.5 text-[14px] text-[#17181b] placeholder:text-[#5c5e63] outline-none focus:outline-2 focus:outline-offset-1 focus:outline-[#17181b]";

export type Campus = { name: string; href: string; current: boolean };
export function LoginView({ brand, kind = "campus", methods = ["google", "microsoft"], office = "school office", campuses = [] }: {
  brand: Brand; kind?: LoginKind; methods?: string[]; office?: string; campuses?: Campus[];
}) {
  const owner = kind === "company";
  const t = useT();
  const params = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  // The message is read once; the address is then cleaned (keeping ?next=), so a reload or a new try starts fresh.
  const [errorCode, setErrorCode] = useState<string | null>(() => params.get("error"));
  const [host, setHost] = useState("");
  const pinSet = params.get("pin") === "set";
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.has("error")) { u.searchParams.delete("error"); window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash); }
    // the address of the other products' sign-in pages is known only in the browser (the server render has no window)
    setHost(window.location.host);
    // Back from Google or Microsoft restores this page from the browser's cache: don't leave a button spinning
    const shown = (e: PageTransitionEvent) => { if (e.persisted) setBusy(null); };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  const [email, setEmail] = useState("");
  const [pinHelp, setPinHelp] = useState(false);
  const [step, setStep] = useState<"email" | "secret">("email");
  const [password, setPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  // Institution people sign in with email + 6-digit PIN (1062); our console keeps the password. Someone who still has an old
  // password may use it one last time (they then choose a PIN).
  // institution people sign in with a PIN; an old password is replaced through "Forgot PIN?" (Google / Microsoft)
  const withPin = !owner;
  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy("password"); setPwError(null); setError(false); setErrorCode(null);
    const r = withPin ? await pinSignIn(email, password, params.get("next")) : await passwordSignIn(email, password, params.get("next"));
    if (!r.ok) { setPwError(r.error); setBusy(null); return; }
    window.location.assign(r.to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  }
  async function fingerprint() {
    if (busy) return;
    setBusy("fingerprint"); setError(false); setErrorCode(null); setPwError(null);
    const r = await fingerprintSignIn(params.get("next"));
    if (!r.ok) { setPwError(r.error); setBusy(null); return; }
    window.location.assign(r.to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  }
  // `to`: where to go after Google / Microsoft; a forgotten or new PIN is set right after, with nobody else involved
  function provider(p: "google" | "microsoft", to?: string) {
    setBusy(p); setErrorCode(null); setError(false);
    const next = to ?? params.get("next");
    window.location.assign(`/auth/${p}/start${next ? `?next=${encodeURIComponent(next)}` : ""}`); // eslint-disable-line @next/next/no-location-assign-relative-destination -- a route handler, not a page
  }
  const withGoogle = methods.includes("google");
  const withMicrosoft = methods.includes("microsoft");
  const message = error ? t("auth.invalid") : errorCode ? errorText(errorCode, office, owner) : null;
  // after "not registered" or "linked to a different login": the next step is another account
  const retry = errorCode && /_(not_registered|other_login)$/.test(errorCode) ? (errorCode.startsWith("microsoft") ? "microsoft" : "google") : null;

  const color = brand.primaryColor || "#17181b";
  const productHref = (key: string) => {
    if (!host) return "#";
    const suffix = /-sbx\./.test(host) ? "-sbx" : "", base = host.replace(/^[^.]+\./, "").replace(/^[^.]*-sbx\./, "");
    return `${window.location.protocol}//${key}${suffix}.${base || "campustwin.org"}/login`;
  };

  const which = withGoogle && withMicrosoft ? "Google or Microsoft" : withMicrosoft ? "Microsoft" : "Google";
  const H1 = "text-[26px] font-[680] leading-8 tracking-[-0.02em] text-[#17181b]";
  const RED = "relative flex h-11 w-full items-center justify-center rounded-[8px] text-[14px] font-semibold text-white transition-[filter] hover:brightness-95 disabled:cursor-wait";
  const REDBG = { background: "linear-gradient(180deg, #da1b2d, #c60a1c 52%, #b20014)", boxShadow: "inset 0 1px 0 rgb(255 255 255 / .42)" };
  const LINK = "text-[13px] font-semibold text-[#17181b] underline underline-offset-[3px]";
  const way = (p: "google" | "microsoft", to?: string, verb = "Continue with") => (
    <button key={p} onClick={() => provider(p, to)} disabled={busy !== null} className={WAY}>
      <span className={WAY_MARK}>{p === "google" ? <GoogleMark /> : <MicrosoftMark />}</span>{verb} {p === "google" ? "Google" : "Microsoft"}
      {busy === p && <span className="absolute right-4"><Spinner /></span>}
    </button>
  );
  const [newHere, setNewHere] = useState(false);
  async function next() {
    if (!/\S+@\S+\.\S+/.test(email)) { setPwError("Type your email."); return; }
    setPwError(null);
    if (owner) { setStep("secret"); return; }
    setBusy("password");
    const known = await pinKnown(email).catch(() => true);
    setBusy(null); setNewHere(!known); setStep("secret");
  }

  // "Forgot PIN?": Google / Microsoft, then a new PIN (no office needed)
  const pinView = (
    <div className="w-full max-w-[360px]">
      <h1 className={H1}>Set a new PIN</h1>
      <p className="mt-1.5 text-[14px] text-[#17181b]">Confirm with {which}, then choose a new PIN.</p>
      <div className="mt-5 grid gap-2">
        {withGoogle && way("google", "/pin/set")}{withMicrosoft && way("microsoft", "/pin/set")}
        {!withGoogle && !withMicrosoft && <p className="text-[14px] font-medium">Google and Microsoft sign-in are off here, so ask your {office} for a link to set your PIN.</p>}
      </div>
      <button type="button" className={`mt-4 ${LINK}`} onClick={() => setPinHelp(false)}>Back</button>
    </div>
  );

  const form = pinHelp ? pinView : (
    <div className="w-full max-w-[360px]">
      {campuses.length > 1 && (
        <select aria-label="Campus" value={campuses.find((c) => c.current)?.href ?? ""} onChange={(e) => window.location.assign(e.target.value)}
          className="mb-4 h-11 w-full cursor-pointer rounded-[8px] bg-[#f1f1f1] px-3 text-[14px] font-semibold text-[#17181b] outline-none focus:outline-2 focus:outline-[#17181b]">
          {campuses.map((c) => <option key={c.href} value={c.href}>{c.name}</option>)}
        </select>
      )}
      <h1 className={H1}>Sign in</h1>
      {pinSet && !message && <p role="status" className="mt-4 rounded-[8px] bg-[#e9f9ee] px-4 py-3 text-[14px] font-medium text-[#17181b]">Your PIN is set. Sign in with your email and PIN.</p>}
      {message && (
        <div role="alert" className="mt-4 rounded-[8px] bg-[#ffe8e8] px-4 py-3 text-[14px] font-medium text-[#b00012]">
          <p>{message}</p>
          {retry && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
              {(retry === "google" ? withGoogle : withMicrosoft) && <button type="button" className="underline" disabled={busy !== null} onClick={() => provider(retry)}>Try a different {retry === "google" ? "Google" : "Microsoft"} account</button>}
              {retry === "google" && withMicrosoft && <button type="button" className="underline" disabled={busy !== null} onClick={() => provider("microsoft")}>Use a Microsoft account</button>}
              {retry === "microsoft" && withGoogle && <button type="button" className="underline" disabled={busy !== null} onClick={() => provider("google")}>Use a Google account</button>}
            </div>
          )}
        </div>
      )}
      <div className="mt-5 grid gap-2">
        {withGoogle && way("google")}{withMicrosoft && way("microsoft")}
        {/* Zoho once its app is registered (owner will share); the demo build shows the button for review only */}
        {process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && !owner && <button type="button" disabled className={WAY} title="Zoho sign-in is coming soon"><span className={WAY_MARK}><ZohoMark /></span>Continue with Zoho</button>}
        <button onClick={fingerprint} disabled={busy !== null} className={WAY}>
          <span className={WAY_MARK}><TouchIdMark /></span>Sign in with fingerprint
          {busy === "fingerprint" && <span className="absolute right-4"><Spinner /></span>}
        </button>
      </div>
      <p className="my-4 text-center text-[13px] font-semibold text-[#17181b]">or</p>
      {/* the email and Next; then the six PIN boxes, or "You're new here" with Google / Microsoft (owner, 25 Dec 2026) */}
      <form onSubmit={(e) => { e.preventDefault(); if (step === "email") void next(); else submitPassword(e); }} className="grid gap-2.5">
        {step === "email" ? (
          <label className="grid gap-1 text-[13px] font-semibold text-[#17181b]"><span>Email<span data-req aria-hidden="true" className="ml-0.5 text-[#d90000]">*</span></span>
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="you@example.com" />
          </label>
        ) : (
          <p className="flex items-center gap-2 text-[14px] font-semibold text-[#17181b]"><span className="min-w-0 truncate">{email}</span>
            <button type="button" className={`shrink-0 ${LINK}`} onClick={() => { setStep("email"); setPassword(""); setPwError(null); setNewHere(false); }}>Change</button></p>
        )}
        {step === "secret" && !owner && newHere && (
          <>
            <div className="rounded-[8px] bg-[#e9f4ff] px-3.5 py-3 text-[14px] text-[#17181b]"><b className="block text-[15px]">You&apos;re new here</b>Set your PIN: confirm it&apos;s you with {which} first.</div>
            <div className="grid gap-2">{withGoogle && way("google", "/pin/set")}{withMicrosoft && way("microsoft", "/pin/set")}</div>
          </>
        )}
        {step === "secret" && !newHere && (withPin ? (
          <div className="grid gap-1 text-[13px] font-semibold text-[#17181b]"><span id="pin-label">PIN<span data-req aria-hidden="true" className="ml-0.5 text-[#d90000]">*</span></span>
            <PinBoxes value={password} onChange={setPassword} onFull={() => (document.getElementById("pin-go") as HTMLButtonElement | null)?.click()} />
          </div>
        ) : (
          <label className="grid gap-1 text-[13px] font-semibold text-[#17181b]"><span>Password<span data-req aria-hidden="true" className="ml-0.5 text-[#d90000]">*</span></span>
            <input type="password" required autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} />
          </label>
        ))}
        {pwError && <p role="alert" className="text-[14px] font-medium text-[#b00012]">{pwError}</p>}
        {!(step === "secret" && newHere) && (
          <button id="pin-go" type="submit" disabled={busy !== null} className={`mt-1 ${RED}`} style={REDBG}>
            {step === "email" ? "Next" : "Sign in"}{busy === "password" && <span className="absolute right-4"><Spinner /></span>}
          </button>
        )}
      </form>
      {!owner && <p className="mt-4"><button type="button" className={LINK} onClick={() => setPinHelp(true)}>Forgot PIN?</button></p>}
    </div>
  );

  // the institution, centred at the top of the white side; never a campus (a parent's children may be at different campuses)
  const brandTop = (
    <div className="absolute inset-x-0 top-10 flex flex-col items-center gap-2.5 px-6 text-center">
      <span className="flex h-[60px] w-[60px] items-center justify-center overflow-hidden rounded-[14px] border-[1.5px] border-[#17181b] bg-white">
        <SchoolEmblem size={50} logo={brand.logo || undefined} monogram={brand.monogram} name={brand.name} />
      </span>
      <b className="text-[20px] font-[680] leading-[26px] tracking-[-0.015em]">{brand.name}</b>
    </div>
  );
  const poweredBy = (
    <p className="absolute inset-x-0 bottom-6 flex items-center justify-center gap-2 text-[12px] font-semibold">Powered by <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-4 w-auto" /></p>
  );
  const institution = (side: React.ReactNode) => (
    <div className="grid min-h-dvh bg-white text-[#17181b] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {side}
      <main className="relative flex min-h-[640px] flex-col items-center justify-center px-6 pb-20 pt-[150px] sm:px-12">{brandTop}{form}{poweredBy}</main>
    </div>
  );

  const preview = <PreviewSwitch kind={kind} />;
  const companyPage = (
    <div className="grid min-h-dvh bg-white text-[#17181b] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="et-glass relative flex min-h-[200px] flex-col justify-between overflow-hidden p-8 text-white sm:p-12">
        <i aria-hidden className="et-aurora" />
        <img src="/brand/eternity-wordmark-white.png" alt="Eternity" className="relative block self-start drop-shadow-[0_2px_12px_rgba(0,0,0,.45)]" style={{ height: 40, width: "auto", maxWidth: 200, objectFit: "contain" }} />
      </aside>
      <main className="relative flex flex-col items-center justify-center px-6 py-14 sm:px-12">
        <details className="absolute right-6 top-6">
          <summary className="flex h-10 cursor-pointer list-none items-center gap-2 rounded-[8px] border-[1.5px] border-[#17181b] px-3.5 text-[14px] font-semibold">
            Signing in to <span className="rounded-[5px] bg-[#17181b] px-2 py-0.5 text-white">Console</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
          </summary>
          <div className="absolute right-0 z-10 mt-2 grid w-56 gap-0.5 rounded-[8px] bg-white p-1.5 shadow-[0_8px_28px_rgb(0_0_0/.14)]">
            {PRODUCTS.map(([k, l]) => <a key={k} href={k === "console" ? "#" : productHref(k)} className="rounded-[6px] px-3 py-2 text-[14px] font-medium hover:bg-[#f1f1f1]" aria-current={k === "console" ? "page" : undefined}>{l}</a>)}
          </div>
        </details>
        {form}
      </main>
    </div>
  );
  const ownPage = institution(
    <aside aria-hidden className="relative min-h-[160px] overflow-hidden lg:min-h-dvh" style={{ background: color }}>
      {brand.loginImage && <img src={brand.loginImage} alt="" className="absolute inset-0 h-full w-full object-cover" />}
    </aside>,
  );
  const campusPage = institution(<aside aria-hidden className="min-h-[140px] lg:min-h-dvh" style={{ background: color }} />);

  if (kind === "company") return (<>{preview}{companyPage}</>);
  if (kind === "own") return (<>{preview}{ownPage}</>);
  return (<>{preview}{campusPage}</>);
}

// The demo build shows every sign-in page side by side for review: company, institution, own domain, new device, set PIN.
function PreviewSwitch({ kind }: { kind: LoginKind }) {
  const [host, setHost] = useState("");
  useEffect(() => setHost(window.location.host), []);
  if (process.env.NEXT_PUBLIC_ETERNITY_SANDBOX !== "1" || !host) return null;
  const on = (label: string) => `${window.location.protocol}//${label}.${host.replace(/^[^.]+\./, "")}`;
  const inst = on("qa-vps-jaipur-sbx"), list: [string, string, boolean][] = [
    ["Company", `${on("console-sbx")}/login`, kind === "company"], ["Institution", `${inst}/login`, kind === "campus"],
    ["Own domain", `${inst}/login?look=own`, kind === "own"], ["New device", `${inst}/login/device?look=1`, false], ["Set PIN", `${inst}/pin/set?look=1`, false],
  ];
  return (
    <nav aria-label="Preview sign-in pages" className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 gap-1 rounded-[10px] bg-[#17181b] p-1.5 shadow-[0_8px_28px_rgb(0_0_0/.25)]">
      {list.map(([l, href, cur]) => <a key={l} href={href} aria-current={cur ? "page" : undefined} className={`rounded-[7px] px-3.5 py-2 text-[13.5px] font-semibold ${cur ? "bg-white text-[#17181b]" : "text-white hover:bg-white/15"}`}>{l}</a>)}
    </nav>
  );
}
