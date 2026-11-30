import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { GOOGLE_ON } from "@/lib/service";
import { ORG_KINDS } from "@/lib/states";
import { StateSelect } from "@/components/setup-forms";
import { inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { startSignup, createWhenSignedIn } from "./actions";

export const metadata = { title: "Start your free trial" };
export const dynamic = "force-dynamic";

export default async function Signup({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sp = await searchParams;
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const email = (claims?.claims?.email as string | undefined) ?? null;
  const signedIn = !!claims?.claims?.sub && !!email;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center bg-cx-bar px-4 text-white">
        <span className="text-[15px] font-semibold tracking-[-0.01em]">Eternity</span>
        <span className="ml-2 text-[15px] text-white/70">HR</span>
        <Link href="/login" className="ml-auto text-[13px] text-white/80 hover:text-white">Sign in</Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-[8vh]">
        <div className="w-full max-w-[460px]">
          <h1 className="text-[24px] font-semibold leading-8 text-cx-text">Start your free trial</h1>
          <p className="mb-6 mt-1 text-[14px] leading-6 text-cx-muted">
            14 days with everything included. People, attendance, leave and payroll for schools, colleges, universities and businesses. Free for up to 10 employees, always.
          </p>
          {sp.error === "expired" && <p role="alert" className="mb-4 rounded-md border border-cx-line bg-cx-card px-3 py-2 text-[13px] text-cx-bad">That sign-up took too long or did not finish. Please start again.</p>}
          <div className="rounded-[10px] border border-cx-line bg-cx-card p-5">
            <ActionForm action={signedIn ? createWhenSignedIn : startSignup} className="space-y-4">
              {signedIn ? (
                <p className="text-[13.5px] text-cx-text-2">Signed in as <b className="font-medium text-cx-text">{email}</b>. You will be the account owner.</p>
              ) : (
                <div>
                  <label htmlFor="email" className={labelCls}>Your work email</label>
                  <input id="email" name="email" type="email" autoComplete="email" required maxLength={200} className={inputCls} />
                  <p className="mt-1 text-[12px] text-cx-faint">You will confirm it by signing in with Google using this email.</p>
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
                  <StateSelect id="state" name="state" required />
                </div>
              </div>
              {!signedIn && !GOOGLE_ON() ? (
                <p className="text-[13px] text-cx-muted">Sign-up is not open on this site yet.</p>
              ) : (
                <Submit className={`${btnPrimary} w-full`} pending={signedIn ? "Creating" : "Continuing"}>{signedIn ? "Create organisation" : "Continue with Google"}</Submit>
              )}
            </ActionForm>
          </div>
          <p className="mt-4 text-[12.5px] leading-5 text-cx-muted">
            Already have an account? <Link href="/login" className={linkCls}>Sign in</Link>. After 14 days your data stays safe and read-only until you choose a plan; nothing is ever deleted.
          </p>
        </div>
      </main>
    </div>
  );
}
