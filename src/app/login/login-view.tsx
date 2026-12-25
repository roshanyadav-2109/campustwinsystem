"use client";
/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useT } from "@/i18n/provider";
import { SchoolEmblem } from "@/components/brand";
import type { Brand } from "@/lib/brand-server";
import { passwordSignIn, pinSignIn } from "@/app/two-step/actions";
import { fingerprintSignIn, FingerprintMark } from "@/components/auth/fingerprint-sign-in";

function GoogleMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  );
}

function MicrosoftMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 21 21" aria-hidden>
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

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

// Three sign-in pages, one form (owner, 25 Dec 2026): bold and crisp, never washed out.
//  company: the Eternity console, for our own staff, with the product being signed in to.
//  campus:  <slug>.campustwin.org, the institution's name and colour, no photo.
//  own:     the institution's own domain: its campus photo (or its colour) beside the form, only "Powered by CampusTwin".
// Six boxes for the six digits: typing moves on, Backspace moves back, a pasted PIN fills them all; the sixth digit signs in.
function PinBoxes({ value, onChange, onFull }: { value: string; onChange: (v: string) => void; onFull: () => void }) {
  const boxes = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const at = (i: number) => document.getElementById(`pin-${i}`) as HTMLInputElement | null;
  const put = (v: string, focus: number) => { const d = v.replace(/\D/g, "").slice(0, 6); onChange(d); at(Math.min(focus, 5))?.focus(); if (d.length === 6) setTimeout(onFull, 0); };
  return (
    <div className="flex gap-2" role="group" aria-labelledby="pin-label">
      {boxes.map((c, i) => (
        <input key={i} id={`pin-${i}`} type="password" inputMode="numeric" autoComplete={i === 0 ? "current-password" : "off"} maxLength={1} value={c} autoFocus={i === 0}
          aria-label={`Digit ${i + 1} of 6`}
          className="h-12 w-11 rounded-[8px] border-[1.5px] border-[#17181b] bg-white text-center text-[20px] font-semibold text-[#17181b] outline-none focus:outline-2 focus:outline-offset-1 focus:outline-[#17181b]"
          onChange={(e) => { const d = e.target.value.replace(/\D/g, ""); if (!d) return; put(value.slice(0, i) + d + value.slice(i + d.length), i + d.length); }}
          onKeyDown={(e) => { if (e.key === "Backspace") { e.preventDefault(); const cut = c ? i : Math.max(0, i - 1); put(value.slice(0, cut) + value.slice(cut + 1), cut); } else if (e.key === "ArrowLeft") at(i - 1)?.focus(); else if (e.key === "ArrowRight") at(i + 1)?.focus(); }}
          onPaste={(e) => { e.preventDefault(); put(e.clipboardData.getData("text"), 5); }} />
      ))}
    </div>
  );
}

export type LoginKind = "company" | "campus" | "own";
const PRODUCTS: [string, string][] = [["console", "Console"], ["finance", "Finance"], ["hrms", "HR"], ["desk", "Desk"], ["ops", "Operations"], ["alumni", "Alumni"], ["placement", "Placement"]];

// white or black words on the institution's colour, whichever reads
function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#fff";
  const n = parseInt(m[1], 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? "#17181b" : "#fff";
}


const OUTLINE = "relative flex h-10 w-full items-center justify-center rounded-[8px] border border-[#17181b] bg-white text-[14px] font-semibold text-[#17181b] transition-colors hover:bg-[#f4f4f4] disabled:cursor-wait";
const FIELD = "h-10 w-full rounded-[8px] border-[1.5px] border-[#17181b] bg-white px-3.5 text-[14px] text-[#17181b] placeholder:text-[#5c5e63] outline-none focus:outline-2 focus:outline-offset-1 focus:outline-[#17181b]";

export function LoginView({ brand, kind = "campus", methods = ["google", "microsoft"], office = "school office" }: {
  brand: Brand; kind?: LoginKind; methods?: string[]; office?: string;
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

  const color = brand.primaryColor || "#17181b", ink = inkOn(color);
  const productHref = (key: string) => {
    if (!host) return "#";
    const suffix = /-sbx\./.test(host) ? "-sbx" : "", base = host.replace(/^[^.]+\./, "").replace(/^[^.]*-sbx\./, "");
    return `${window.location.protocol}//${key}${suffix}.${base || "campustwin.org"}/login`;
  };

  const both = withGoogle && withMicrosoft, which = both ? "Google or Microsoft" : withMicrosoft ? "Microsoft" : "Google";
  const pinView = (
    <div className="w-full max-w-[360px]">
      <h1 className="text-[26px] font-[680] leading-8 tracking-[-0.02em] text-[#17181b]">Set a new PIN</h1>
      <p className="mt-1.5 text-[14px] text-[#17181b]">Confirm with {which}, then choose a new PIN.</p>
      <div className="mt-5 grid gap-2">
        {withGoogle && <button onClick={() => provider("google", "/pin/set")} disabled={busy !== null} className={OUTLINE}><span className="absolute left-4"><GoogleMark size={20} /></span>Continue with Google{busy === "google" && <span className="absolute right-4"><Spinner /></span>}</button>}
        {withMicrosoft && <button onClick={() => provider("microsoft", "/pin/set")} disabled={busy !== null} className={OUTLINE}><span className="absolute left-4"><MicrosoftMark size={18} /></span>Continue with Microsoft{busy === "microsoft" && <span className="absolute right-4"><Spinner /></span>}</button>}
        {!withGoogle && !withMicrosoft && <p className="text-[14px] font-medium">Google and Microsoft sign-in are off here, so ask your {office} for a link to set your PIN.</p>}
      </div>
      <button type="button" className="mt-4 text-[13px] font-semibold text-[#17181b] underline underline-offset-[3px]" onClick={() => setPinHelp(false)}>Back</button>
    </div>
  );

  const form = pinHelp ? pinView : (
    <div className="w-full max-w-[360px]">
      <h1 className="text-[26px] font-[680] leading-8 tracking-[-0.02em] text-[#17181b]">Sign in</h1>

      {pinSet && !message && <p role="status" className="mt-5 rounded-[8px] bg-[#f1f1f1] px-4 py-3 text-[14px] font-medium text-[#17181b]">Your PIN is set. Sign in with your email and PIN.</p>}
      {message && (
        <div role="alert" className="mt-5 rounded-[8px] bg-[#ffe8e8] px-4 py-3 text-[14px] font-medium text-[#b00012]">
          <p>{message}</p>
          {retry && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
              {(retry === "google" ? withGoogle : withMicrosoft) && (
                <button type="button" className="underline" disabled={busy !== null} onClick={() => provider(retry)}>
                  Try a different {retry === "google" ? "Google" : "Microsoft"} account
                </button>
              )}
              {retry === "google" && withMicrosoft && <button type="button" className="underline" disabled={busy !== null} onClick={() => provider("microsoft")}>Use a Microsoft account</button>}
              {retry === "microsoft" && withGoogle && <button type="button" className="underline" disabled={busy !== null} onClick={() => provider("google")}>Use a Google account</button>}
            </div>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-2">
        {withGoogle && (
          <button onClick={() => provider("google")} disabled={busy !== null} className={OUTLINE}>
            <span className="absolute left-4"><GoogleMark size={20} /></span>Continue with Google
            {busy === "google" && <span className="absolute right-4"><Spinner /></span>}
          </button>
        )}
        {withMicrosoft && (
          <button onClick={() => provider("microsoft")} disabled={busy !== null} className={OUTLINE}>
            <span className="absolute left-4"><MicrosoftMark size={18} /></span>Continue with Microsoft
            {busy === "microsoft" && <span className="absolute right-4"><Spinner /></span>}
          </button>
        )}
        {/* Zoho comes once its app is registered (owner will share); the demo build shows the button for review only */}
        {process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" && !owner && (
          <button type="button" disabled className={OUTLINE} title="Zoho sign-in is coming soon">
            <span className="absolute left-4 grid h-5 w-5 place-items-center rounded-[4px] bg-[#e42527] text-[11px] font-bold text-white">Z</span>Continue with Zoho
          </button>
        )}
        <button onClick={fingerprint} disabled={busy !== null} className={OUTLINE}>
          <span className="absolute left-4 text-[#17181b]"><FingerprintMark /></span>Sign in with fingerprint
          {busy === "fingerprint" && <span className="absolute right-4"><Spinner /></span>}
        </button>
      </div>

      <p className="my-4 text-center text-[13px] font-semibold text-[#17181b]">or</p>
      {/* two steps (owner, 25 Dec 2026): the email and Next, then the 6-digit PIN in six boxes (or the old password) */}
      <form onSubmit={(e) => { e.preventDefault(); if (step === "email") { if (/\S+@\S+\.\S+/.test(email)) { setStep("secret"); setPwError(null); } else setPwError("Type your email."); } else submitPassword(e); }} className="grid gap-2.5">
        {step === "email" ? (
          <label className="grid gap-1 text-[13px] font-semibold text-[#17181b]"><span>Email<span data-req aria-hidden="true" className="ml-0.5 text-[#d90000]">*</span></span>
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} placeholder="you@example.com" />
          </label>
        ) : (
          <p className="flex items-center gap-2 text-[14px] font-semibold text-[#17181b]"><span className="min-w-0 truncate">{email}</span>
            <button type="button" className="shrink-0 text-[13px] underline underline-offset-[3px]" onClick={() => { setStep("email"); setPassword(""); setPwError(null); }}>Change</button></p>
        )}
        {step === "secret" && (withPin ? (
          <div className="grid gap-1 text-[13px] font-semibold text-[#17181b]"><span id="pin-label">PIN<span data-req aria-hidden="true" className="ml-0.5 text-[#d90000]">*</span></span>
            <PinBoxes value={password} onChange={setPassword} onFull={() => (document.getElementById("pin-go") as HTMLButtonElement | null)?.click()} />
          </div>
        ) : (
          <label className="grid gap-1 text-[13px] font-semibold text-[#17181b]"><span>Password<span data-req aria-hidden="true" className="ml-0.5 text-[#d90000]">*</span></span>
            <input type="password" required autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD} />
          </label>
        ))}
        {pwError && <p role="alert" className="text-[14px] font-medium text-[#b00012]">{pwError}</p>}
        <button id="pin-go" type="submit" disabled={busy !== null} className="relative mt-1 flex h-10 w-full items-center justify-center rounded-[8px] text-[14px] font-semibold text-white transition-[filter] hover:brightness-95"
          style={{ background: "linear-gradient(180deg, #da1b2d, #c60a1c 52%, #b20014)", boxShadow: "inset 0 1px 0 rgb(255 255 255 / .42)" }}>
          {step === "email" ? "Next" : "Sign in"}
          {busy === "password" && <span className="absolute right-4"><Spinner /></span>}
        </button>
      </form>
      {/* one short row under the form (owner, 25 Dec 2026: no long help text, no parent codes) */}
      {!owner && (
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[13px] font-semibold text-[#17181b]">
          <button type="button" className="underline underline-offset-[3px]" onClick={() => setPinHelp(true)}>Forgot PIN?</button>
          <button type="button" className="underline underline-offset-[3px]" onClick={() => setPinHelp(true)}>First time?</button>
        </p>
      )}
    </div>
  );

  const nameBlock = (big: boolean) => (
    <span className="inline-flex items-center gap-3.5">
      <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-white ${big ? "h-14 w-14" : "h-11 w-11"}`}>
        <SchoolEmblem size={big ? 46 : 36} logo={brand.logo || undefined} monogram={brand.monogram} name={brand.name} />
      </span>
      <span className="leading-tight">
        <span className={`block font-[680] tracking-[-0.015em] ${big ? "text-[24px] leading-[30px]" : "text-[17px]"}`}>{brand.name}</span>
        {brand.place && <span className={`block ${big ? "text-[16px]" : "text-[14px]"}`}>{brand.place}</span>}
      </span>
    </span>
  );

  const preview = <PreviewSwitch kind={kind} />;
  const companyPage = (
    <div className="grid min-h-dvh bg-white text-[#17181b] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="flex min-h-[200px] flex-col justify-between bg-[#17181b] p-8 text-white sm:p-12">
        <img src="/brand/eternity-wordmark-white.png" alt="Eternity" width={146} height={36} className="h-9 w-auto" />
        <p className="hidden text-[40px] font-[680] leading-[46px] tracking-[-0.03em] lg:block">Console</p>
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
  const ownPage = (
    <div className="grid min-h-dvh bg-white text-[#17181b] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <aside className="relative min-h-[220px] overflow-hidden lg:min-h-dvh" style={{ background: color, color: ink }}>
        {brand.loginImage
          ? <img src={brand.loginImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
          : null}
        {brand.loginImage
          ? <div className="absolute bottom-0 left-0 m-6 rounded-[10px] px-5 py-4 sm:m-10" style={{ background: color, color: ink }}>{nameBlock(true)}</div>
          : <div className="absolute inset-0 flex items-center justify-center p-10">{nameBlock(true)}</div>}
      </aside>
      <main className="flex flex-col items-center justify-center px-6 py-12 sm:px-12">{form}<p className="mt-10 w-full max-w-[360px] text-[12px]">Powered by CampusTwin</p></main>
    </div>
  );
  const campusPage = (
    <div className="grid min-h-dvh bg-white text-[#17181b] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="relative flex min-h-[200px] items-center justify-center p-10 lg:min-h-dvh" style={{ background: color, color: ink }}>{nameBlock(true)}</aside>
      <main className="flex flex-col items-center justify-center px-6 py-14 sm:px-12">{form}<p className="mt-10 w-full max-w-[360px] text-[12px]">Powered by CampusTwin</p></main>
    </div>
  );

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
