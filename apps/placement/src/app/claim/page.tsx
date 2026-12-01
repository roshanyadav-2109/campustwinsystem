import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { GOOGLE_ON, MICROSOFT_ON } from "@/lib/service";
import { heldClaim, emailHint } from "@/lib/gate";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm, Submit } from "@/components/action-form";
import { inputCls, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { claimStart, claimProvider, claimPassword, claimFinish } from "./actions";

export const metadata = { title: "Claim your student record" };
export const dynamic = "force-dynamic";

// Three steps for a student with no access yet: (1) details the office gave them, (2) sign in, (3) link the record.
export default async function Claim({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  await searchParams;
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const signedIn = !!data?.claims?.sub;
  const h = await heldClaim();

  if (signedIn) {
    return (
      <AuthFrame wide title="Link your student record" sub={`Signed in as ${String(data?.claims?.email ?? "")}. Your record's email must be this login's email.`}>
        <ActionForm action={claimFinish} className="space-y-4">
          <div><label htmlFor="roll" className={labelCls}>Roll number</label><input id="roll" name="roll" required maxLength={40} defaultValue={h?.roll ?? ""} className={inputCls} /></div>
          <div><label htmlFor="code" className={labelCls}>Code from your placement office</label><input id="code" name="code" required maxLength={12} autoComplete="off" defaultValue={h?.code ?? ""} className={`${inputCls} uppercase`} /></div>
          <Submit className={`${btnPrimary} w-full`} pending="Linking">Link my record</Submit>
        </ActionForm>
        <form action="/auth/signout" method="post"><button className="text-[12.5px] text-cx-muted hover:underline">Sign in with another account</button></form>
      </AuthFrame>
    );
  }

  if (h) {
    return (
      <AuthFrame wide title="Now sign in" sub={`Your details match. Sign in as ${emailHint(h.email)} to link the record. Google or Microsoft is quickest; it confirms the email belongs to you.`}>
        <ActionForm action={claimProvider} className="space-y-2">
          {GOOGLE_ON() && <button name="method" value="google" className={`${btnGhost} w-full`}>Continue with Google</button>}
          {MICROSOFT_ON() && <button name="method" value="microsoft" className={`${btnGhost} w-full`}>Continue with Microsoft</button>}
        </ActionForm>
        <ActionForm action={claimPassword} className="space-y-2 border-t border-cx-line pt-4">
          <p className="text-[13px] leading-5 text-cx-text-2">No Google or Microsoft account on that email? Set a password instead. You will also set up a code from an authenticator app.</p>
          <Submit className={`${btnPrimary} w-full`} pending="Preparing">Set a password</Submit>
        </ActionForm>
        <p className="text-[12.5px] leading-5 text-cx-muted">Already have a login for this email? <Link href="/login?next=/claim" className="font-medium text-cx-link hover:underline">Sign in</Link> and you will come back here.</p>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame wide title="Claim your student record" sub="Your placement office has your record. Enter the email they have for you, your roll number and the code they gave you.">
      <ActionForm action={claimStart} className="space-y-4">
        <div><label htmlFor="email" className={labelCls}>Email on your record</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={200} className={inputCls} /></div>
        <div><label htmlFor="roll" className={labelCls}>Roll number</label><input id="roll" name="roll" required maxLength={40} className={inputCls} /></div>
        <div><label htmlFor="code" className={labelCls}>Code from your placement office</label><input id="code" name="code" required maxLength={12} autoComplete="off" className={`${inputCls} uppercase`} /></div>
        <Submit className={`${btnPrimary} w-full`} pending="Checking">Continue</Submit>
      </ActionForm>
      <p className="text-[12.5px] leading-5 text-cx-muted">No code? Ask your placement office. Codes work for 30 days and stop after five wrong tries.</p>
    </AuthFrame>
  );
}
