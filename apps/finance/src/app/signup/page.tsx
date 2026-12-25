import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { GOOGLE_ON, MICROSOFT_ON } from "@/lib/service";
import { ORG_KINDS, SIGNUP_STATES } from "@/lib/roles";
import { inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Turnstile } from "@/components/turnstile";
import { startSignup, createWhenSignedIn } from "./actions";

export const metadata = { title: "Start your free trial" };
export const dynamic = "force-dynamic";

export default async function Signup({ searchParams }: { searchParams: Promise<{ error?: string; email?: string; new?: string }> }) {
  const sp = await searchParams;
  // arrived from sign-in with a Google/Microsoft account that is not on any organisation yet: one flow, no dead end (25 Dec 2026)
  const pre = typeof sp.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sp.email) && sp.email.length <= 200 ? sp.email.toLowerCase() : "";
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const email = (claims?.claims?.email as string | undefined) ?? null;
  const signedIn = !!claims?.claims?.sub && !!email;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold tracking-[-0.01em]">Eternity</span>
        <span className="ml-2 text-[15px] text-white/70">Finance</span>
        <Link href="/login" className="ml-auto text-[13px] text-white/80 hover:text-white">Sign in</Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-[8vh]">
        <div className="w-full max-w-[460px]">
          <h1 className="text-[24px] font-semibold leading-8 text-cx-text">{sp.new ? "Welcome, you\u2019re new here" : "Start your free trial"}</h1>
          {sp.new && pre && <p className="mt-1 text-[13.5px] text-cx-text-2"><b className="font-medium text-cx-text">{pre}</b> is not part of an organisation yet. Create yours below to start your free trial.</p>}
          <p className="mb-6 mt-1 text-[14px] leading-6 text-cx-muted">
            14 days with everything included. Accounts, invoices, receipts, GST, bank reconciliation and reports for schools, colleges, universities, trusts and businesses. We never hold your money.
          </p>
          {sp.error === "expired" && <p role="alert" className="mb-4 rounded-md border border-cx-line bg-cx-card px-3 py-2 text-[13px] text-cx-bad">That sign-up took too long or did not finish. Please start again.</p>}
          <div className="rounded-[10px] border border-cx-line bg-cx-card p-5">
            <ActionForm action={signedIn ? createWhenSignedIn : startSignup} className="space-y-4">
              {signedIn ? (
                <p className="text-[13.5px] text-cx-text-2">Signed in as <b className="font-medium text-cx-text">{email}</b>. You will be the account owner.</p>
              ) : (
                <div>
                  <label htmlFor="email" className={labelCls}>Your work email</label>
                  <input id="email" name="email" type="email" autoComplete="email" required maxLength={200} defaultValue={pre} className={inputCls} />
                  <p className="mt-1 text-[12px] text-cx-faint">Google and Microsoft confirm this email when you sign in with them.</p>
                </div>
              )}
              <div>
                <label htmlFor="name" className={labelCls}>Organisation name</label>
                <input id="name" name="name" required minLength={2} maxLength={120} className={inputCls} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="kind" className={labelCls}>Type</label>
                  <select id="kind" name="kind" required defaultValue="" className={inputCls}>
                    <option value="" disabled>Choose</option>
                    {ORG_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="state" className={labelCls}>State</label>
                  <select id="state" name="state" required defaultValue="" className={inputCls}>
                    <option value="" disabled>Choose</option>
                    {SIGNUP_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>
              {signedIn ? (
                <Submit className={`${btnPrimary} w-full`} pending="Creating">Create organisation</Submit>
              ) : (
                <div className="space-y-3">
                  <Turnstile />
                  {GOOGLE_ON() && <button name="method" value="google" className={`${btnGhost} w-full`}>Continue with Google (recommended)</button>}
                  {MICROSOFT_ON() && <button name="method" value="microsoft" className={`${btnGhost} w-full`}>Continue with Microsoft (recommended)</button>}
                  <details className="rounded-md border border-cx-line p-3">
                    <summary className="cursor-pointer text-[13px] font-medium text-cx-text-2">Or use an email and password</summary>
                    <div className="mt-3 space-y-3">
                      <div><label htmlFor="password" className={labelCls}>Password</label><input id="password" name="password" type="password" autoComplete="new-password" minLength={10} className={inputCls} /></div>
                      <div><label htmlFor="again" className={labelCls}>Type it again</label><input id="again" name="again" type="password" autoComplete="new-password" minLength={10} className={inputCls} /></div>
                      <p className="text-[12px] text-cx-faint">At least 10 characters. You will then set up a second step: a code from an authenticator app.</p>
                      <button name="method" value="password" className={`${btnPrimary} w-full`}>Create with a password</button>
                    </div>
                  </details>
                </div>
              )}
            </ActionForm>
          </div>
          <p className="mt-4 text-[12.5px] leading-5 text-cx-muted">
            Already have an account? <Link href="/login" className={linkCls}>Sign in</Link>. After 14 days your books stay safe and read-only until you choose a plan; nothing is ever deleted.
          </p>
        </div>
      </main>
    </div>
  );
}
