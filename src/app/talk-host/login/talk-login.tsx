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
  // design view "signin" (talk.html): always dark, sharp corners, the same sign-in methods as the ERP
  const rule = (t: string) => (
    <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "22px 0 12px", fontSize: 13 }} className="ter">
      <span style={{ flex: 1, height: 1, background: "var(--line)" }} />{t}<span style={{ flex: 1, height: 1, background: "var(--line)" }} />
    </div>
  );
  return (
    <div className="tk">
      <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: "24px 20px" }}>
        <div style={{ width: "min(400px,100%)" }} className="in">
          <span className="mark" style={{ width: 40, height: 40, fontSize: 17, borderRadius: 4 }}>T</span>
          <h1 style={{ fontSize: 28, letterSpacing: "-.02em", margin: "20px 0 4px", fontWeight: 700 }}>Sign in to {name}</h1>
          <p className="sec" style={{ margin: "0 0 24px", fontSize: 15 }}>{description || (university ? "The community of every campus." : "The community of your institution.")}</p>
          {error && <div style={{ marginBottom: 16 }}><div className="banner" role="alert" style={{ margin: 0, boxShadow: "inset 0 0 0 1px rgba(255,78,69,.22)" }}>
            <span className="mi" style={{ color: "#ff4e45", display: "inline-grid" }}><svg className="i" width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M10 1.6a8.4 8.4 0 1 1 0 16.8 8.4 8.4 0 0 1 0-16.8zM8.9 5v6.4h2.2V5zm0 8.2v2.2h2.2v-2.2z" /></svg></span>
            <span><b style={{ color: "var(--ink)", fontWeight: 600 }}>Couldn’t sign in.</b> <span className="sub">{error}</span></span></div></div>}
          <div style={{ display: "grid", gap: 8 }}>
            <button type="button" className="btn" style={{ height: 44 }} disabled={busy !== null} onClick={() => go("google", !!error)}>
              {busy === "google" ? <span className="spin" /> : null}{error ? "Try a different Google account" : "Sign in with Google"}</button>
            <button type="button" className="btn" style={{ height: 44 }} disabled={busy !== null} onClick={() => go("microsoft")}>
              {busy === "microsoft" ? <span className="spin" /> : null}{error ? "Use a Microsoft account" : "Sign in with Microsoft"}</button>
            <button type="button" className="btn" style={{ height: 44 }} disabled={busy !== null} onClick={fingerprint}>
              {busy === "fingerprint" ? <span className="spin" /> : null}Sign in with fingerprint</button>
          </div>
          {rule("or email and password")}
          <form onSubmit={submitPassword} style={{ display: "grid", gap: 8 }}>
            <input className="field" type="email" required autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className="field" type="password" required autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="submit" className="btn pri" style={{ height: 44 }} disabled={busy !== null || !email || !password}>{busy === "password" ? <span className="spin" /> : null}Sign in</button>
          </form>
          {demos.length > 0 && (
            <>
              {rule("or try a demo role")}
              <div style={{ display: "grid", gap: 8 }}>
                {demos.map((a) => (
                  <button key={a.email} type="button" className="btn" style={{ height: 44 }} disabled={busy !== null} onClick={() => demo(a.email)}>
                    {busy === a.email ? <span className="spin" /> : null}{a.label}</button>
                ))}
              </div>
            </>
          )}
          <p className="ter" style={{ fontSize: 13, marginTop: 20 }}>Only the students and staff of the institution can read and post. Every post shows its writer’s name.</p>
        </div>
      </div>
    </div>
  );
}
