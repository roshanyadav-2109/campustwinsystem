"use client";
/* eslint-disable @next/next/no-img-element -- static brand wordmark from /public */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useT } from "@/i18n/provider";
import { SchoolEmblem } from "@/components/brand";
import type { Brand } from "@/lib/brand-server";
import { DEMO_GROUPS, type DemoAccount } from "@/lib/demo";
import { demoSignIn } from "@/app/login/actions";
import { passwordSignIn } from "@/app/two-step/actions";
import { fingerprintSignIn, FingerprintMark } from "@/components/auth/fingerprint-sign-in";
import { safeNext } from "@/lib/safe-next";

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

// One sign-in screen. On a school subdomain it carries that school's logo, name
// and colour; on the console host it carries the CampusTwin mark. Same layout.
export function LoginView({ brand, owner = false, demos = [], methods = ["google", "microsoft"], office = "school office" }: {
  brand: Brand; owner?: boolean; demos?: DemoAccount[]; methods?: string[]; office?: string;
}) {
  const t = useT();
  const params = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  // The message is read once; the address is then cleaned (keeping ?next=), so a reload or a new try starts fresh.
  const [errorCode, setErrorCode] = useState<string | null>(() => params.get("error"));
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.has("error")) { u.searchParams.delete("error"); window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash); }
    // Back from Google or Microsoft restores this page from the browser's cache: don't leave a button spinning
    const shown = (e: PageTransitionEvent) => { if (e.persisted) setBusy(null); };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  async function openDemo(em: string) {
    setBusy(em); setError(false); setErrorCode(null);
    const r = await demoSignIn(em);
    if (!r.ok) { setError(true); setBusy(null); return; }
    // one full page load: push + refresh built the dashboard twice (about 30 ms of Worker CPU each on the free plan)
    window.location.assign(safeNext(params.get("next"))); // eslint-disable-line @next/next/no-location-assign-relative-destination
  }
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy("password"); setPwError(null); setError(false); setErrorCode(null);
    const r = await passwordSignIn(email, password, params.get("next"));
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
  function provider(p: "google" | "microsoft") {
    setBusy(p); setErrorCode(null); setError(false);
    const next = params.get("next");
    window.location.assign(`/auth/${p}/start${next ? `?next=${encodeURIComponent(next)}` : ""}`); // eslint-disable-line @next/next/no-location-assign-relative-destination -- a route handler, not a page
  }
  const withGoogle = methods.includes("google");
  const withMicrosoft = methods.includes("microsoft");
  const account = withGoogle && withMicrosoft ? "Google or Microsoft account" : withMicrosoft ? "Microsoft account" : "Google account";
  const message = error ? t("auth.invalid") : errorCode ? errorText(errorCode, office, owner) : null;
  // after "not registered" or "linked to a different login": the next step is another account
  const retry = errorCode && /_(not_registered|other_login)$/.test(errorCode) ? (errorCode.startsWith("microsoft") ? "microsoft" : "google") : null;

  return (
    <div className="flex min-h-dvh flex-col bg-cx-bg" style={owner ? undefined : { borderTop: `4px solid ${brand.primaryColor || "#18181b"}` }}>
      <header className="px-6 py-6 sm:px-10">
        {owner ? (
          <span className="inline-flex items-center gap-2.5">
            <img src="/brand/campustwin-wordmark.webp" alt="CampusTwin" className="h-6 w-auto" />
            <span className="border-l border-cx-line-strong pl-2.5 text-[14px] font-medium text-cx-text-2">Console</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-md border border-cx-line bg-white">
              <SchoolEmblem size={34} logo={brand.logo || undefined} monogram={brand.monogram} name={brand.name} />
            </span>
            <span className="leading-tight">
              <span className="block text-[15px] font-semibold text-cx-text">{brand.name}</span>
              {brand.place && <span className="block text-[12.5px] text-cx-muted">{brand.place}</span>}
            </span>
          </span>
        )}
      </header>

      <main className="flex flex-1 justify-center px-6 pb-16 pt-[10vh]">
        <div className="w-full max-w-[400px]">
          <h1 className="text-[32px] font-semibold leading-10 text-cx-text">Sign in</h1>

          {message && (
            <div role="alert" className="mt-4 rounded-md border border-cx-bad/25 bg-cx-bad/[0.06] px-3 py-2 text-[13px] text-cx-bad">
              <p>{message}</p>
              {retry && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-medium">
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

          {withGoogle && (
            <button
              onClick={() => provider("google")}
              disabled={busy !== null}
              className="relative mt-6 flex h-10 w-full items-center justify-center rounded-md border border-cx-line-strong bg-white text-[14px] font-medium text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-60"
            >
              <span className="absolute left-3"><GoogleMark /></span>
              Sign in with Google
              {busy === "google" && <span className="absolute right-3"><Spinner /></span>}
            </button>
          )}
          {withMicrosoft && (
            <button
              onClick={() => provider("microsoft")}
              disabled={busy !== null}
              className={`relative ${withGoogle ? "mt-2" : "mt-6"} flex h-10 w-full items-center justify-center rounded-md border border-cx-line-strong bg-white text-[14px] font-medium text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-60`}
            >
              <span className="absolute left-3"><MicrosoftMark /></span>
              Sign in with Microsoft
              {busy === "microsoft" && <span className="absolute right-3"><Spinner /></span>}
            </button>
          )}

          <button
            onClick={fingerprint}
            disabled={busy !== null}
            className={`relative ${withGoogle || withMicrosoft ? "mt-2" : "mt-6"} flex h-10 w-full items-center justify-center rounded-md border border-cx-line-strong bg-white text-[14px] font-medium text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-60`}
          >
            <span className="absolute left-3 text-cx-text"><FingerprintMark /></span>
            Sign in with fingerprint
            {busy === "fingerprint" && <span className="absolute right-3"><Spinner /></span>}
          </button>

          <div className="my-6 flex items-center gap-4 text-[13px] text-cx-muted">
            <span className="h-px flex-1 bg-cx-line" />
            or use your email and password
            <span className="h-px flex-1 bg-cx-line" />
          </div>
          <form onSubmit={submitPassword} className="space-y-2">
            <input type="email" required autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)}
              className="h-10 w-full rounded-md border border-cx-line-strong bg-white px-3 text-[14px] text-cx-text placeholder:text-cx-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cx-line-strong" />
            <input type="password" required autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="h-10 w-full rounded-md border border-cx-line-strong bg-white px-3 text-[14px] text-cx-text placeholder:text-cx-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cx-line-strong" />
            {pwError && <p role="alert" className="text-[13px] text-cx-bad">{pwError}</p>}
            <button type="submit" disabled={busy !== null || !email || !password}
              className="relative flex h-10 w-full items-center justify-center rounded-md bg-cx-text text-[14px] font-medium text-white transition-colors hover:bg-black disabled:opacity-60">
              Sign in
              {busy === "password" && <span className="absolute right-3"><Spinner /></span>}
            </button>
            <p className="text-[12.5px] leading-5 text-cx-muted">After your password you confirm with your fingerprint or an authenticator app. New here? Your {owner ? "CampusTwin contact" : office} gives you a link to set your password.</p>
          </form>

          {!owner && demos.length > 0 && (
            <>
              <div className="my-6 flex items-center gap-4 text-[13px] text-cx-muted">
                <span className="h-px flex-1 bg-cx-line" />
                or try a demo role
                <span className="h-px flex-1 bg-cx-line" />
              </div>
              <div className="space-y-4">
                {DEMO_GROUPS.filter((g) => demos.some((a) => a.group === g)).map((g) => (
                  <div key={g}>
                    {demos.length > 8 && <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-cx-muted">{g}</div>}
                    <div className="grid grid-cols-2 gap-2">
                      {demos.filter((a) => a.group === g).map((a) => (
                        <button
                          key={a.email}
                          onClick={() => openDemo(a.email)}
                          disabled={busy !== null}
                          title={a.note}
                          className="flex min-h-10 items-center justify-between gap-2 rounded-md border border-cx-line-strong bg-white px-3 py-1.5 text-left text-[13.5px] leading-tight text-cx-text transition-colors hover:bg-cx-raised disabled:opacity-60"
                        >
                          <span>{a.label}</span>
                          {busy === a.email && <Spinner />}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <p className="mt-6 text-[13px] leading-5 text-cx-muted">
            {owner
              ? `Use the ${account} your access was granted to.`
              : `Use the ${account} your ${office === "school office" ? "school" : "institution"} has on record for you.`}
          </p>
        </div>
      </main>

      {!owner && (
        <footer className="px-6 pb-6 text-[12px] text-cx-muted sm:px-10">Powered by CampusTwin</footer>
      )}
    </div>
  );
}
