"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import type { DemoAccount } from "@/lib/demo";
import { talkDemoSignIn } from "@/app/login/actions";
import { passwordSignIn } from "@/app/two-step/actions";
import { fingerprintSignIn } from "@/components/auth/fingerprint-sign-in";

const ERRORS: Record<string, string> = {
  not_registered: "This account isn't on the records of any institution of this forum. Try the account your institution has on record for you.",
  other_login: "Your record is linked to a different sign-in. Ask your institution's office.",
  ambiguous: "This email is on more than one record. Ask your institution's office.",
  expired: "That sign-in took too long or was opened in another browser. Try again.",
  failed: "Sign-in didn't go through. Try again.",
  off: "This sign-in isn't set up yet.",
};
const message = (code: string | null) => {
  if (!code) return null;
  const k = code.replace(/^(google|ms)_/, "");
  return ERRORS[k] ?? ERRORS.failed;
};

export function TalkLogin({ name, description, university, demos = [] }: { name: string; description: string; university: boolean; demos?: DemoAccount[] }) {
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(() => message(params.get("error")));
  const [busy, setBusy] = useState<string | null>(null);
  const next = safeNext(params.get("next"));
  // the message shows once; the address is cleaned so trying again starts fresh
  useEffect(() => {
    if (!params.get("error")) return;
    const u = new URL(window.location.href);
    u.searchParams.delete("error");
    window.history.replaceState(null, "", u.pathname + u.search);
  }, [params]);
  useEffect(() => {
    const show = (e: PageTransitionEvent) => { if (e.persisted) setBusy(null); };
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, []);
  const go = (provider: "google" | "microsoft", pick = false) => {
    setError(null); setBusy(provider);
    const q = new URLSearchParams({ next: next === "/dashboard" ? "/" : next });
    if (pick) q.set("select", "1");
    // a route handler (Google / Microsoft sign-in), not a page: a full navigation
    window.location.assign(`/auth/${provider}/start?${q.toString()}`); // eslint-disable-line @next/next/no-location-assign-relative-destination
  };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null); setBusy("password");
    const r = await passwordSignIn(email, password, next === "/dashboard" ? "/" : next);
    if (!r.ok) { setError(r.error); setBusy(null); return; }
    window.location.assign(r.to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  };
  const fingerprint = async () => {
    if (busy) return;
    setError(null); setBusy("fingerprint");
    const r = await fingerprintSignIn(next === "/dashboard" ? "/" : next);
    if (!r.ok) { setError(r.error); setBusy(null); return; }
    window.location.assign(r.to); // eslint-disable-line @next/next/no-location-assign-relative-destination
  };
  const demo = async (email: string) => {
    setError(null); setBusy(email);
    const r = await talkDemoSignIn(email);
    if (!r.ok) { setError("That demo sign-in didn't go through. Try again."); setBusy(null); return; }
    window.location.assign(next === "/dashboard" ? "/" : next);
  };
  return (
    <div className="mx-auto mt-[8vh] max-w-[400px] rounded-sm border border-hair bg-white p-6">
      <h1 className="text-[26px] font-semibold text-ink-900">Sign in to {name}</h1>
      <p className="mt-1 text-[13px] text-ink-500">{description || (university
        ? "The community of every campus. Sign in with your institution's account."
        : "The community of your institution. Sign in with your institution's account.")}</p>
      {error && <p role="alert" className="mt-4 rounded-sm border border-down/30 bg-down/5 px-3 py-2 text-[13px] text-down">{error}</p>}
      <div className="mt-5 space-y-2">
        <button type="button" disabled={busy !== null} onClick={() => go("google", !!error)}
          className="flex h-10 w-full items-center justify-center rounded-sm border border-hair bg-white text-[14px] font-medium text-ink-900 hover:bg-panel disabled:opacity-60">
          {error ? "Try a different Google account" : "Sign in with Google"}{busy === "google" ? "…" : ""}
        </button>
        <button type="button" disabled={busy !== null} onClick={() => go("microsoft")}
          className="flex h-10 w-full items-center justify-center rounded-sm border border-hair bg-white text-[14px] font-medium text-ink-900 hover:bg-panel disabled:opacity-60">
          {error ? "Use a Microsoft account" : "Sign in with Microsoft"}{busy === "microsoft" ? "…" : ""}
        </button>
        <button type="button" disabled={busy !== null} onClick={fingerprint}
          className="flex h-10 w-full items-center justify-center rounded-sm border border-hair bg-white text-[14px] font-medium text-ink-900 hover:bg-panel disabled:opacity-60">
          Sign in with fingerprint{busy === "fingerprint" ? "…" : ""}
        </button>
      </div>
      <form onSubmit={submitPassword} className="mt-5 space-y-2">
        <div className="mb-2 flex items-center gap-3 text-[12px] text-ink-500"><span className="h-px flex-1 bg-hair" />or use your email and password<span className="h-px flex-1 bg-hair" /></div>
        <input type="email" required autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-10 w-full rounded-sm border border-hair bg-white px-3 text-[14px]" />
        <input type="password" required autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-10 w-full rounded-sm border border-hair bg-white px-3 text-[14px]" />
        <button type="submit" disabled={busy !== null || !email || !password} className="flex h-10 w-full items-center justify-center rounded-sm bg-ink-900 text-[14px] font-medium text-white disabled:opacity-60">Sign in{busy === "password" ? "…" : ""}</button>
      </form>
      {demos.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 flex items-center gap-3 text-[12px] text-ink-500"><span className="h-px flex-1 bg-hair" />or try a demo role<span className="h-px flex-1 bg-hair" /></div>
          <div className="grid gap-2">
            {demos.map((a) => (
              <button key={a.email} type="button" disabled={busy !== null} onClick={() => demo(a.email)}
                className="flex h-9 w-full items-center justify-center rounded-sm border border-hair bg-white text-[13.5px] text-ink-900 hover:bg-panel disabled:opacity-60">
                {a.label}{busy === a.email ? "…" : ""}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="mt-5 text-[12px] text-ink-500">Only the students and staff of the institution can read and post. Every post shows its writer&apos;s name.</p>
    </div>
  );
}
