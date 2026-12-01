import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { isPending } from "@/lib/auth/gate";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls, linkCls } from "@/components/ui";
import { claimRecord } from "./actions";

export const metadata = { title: "Link your student record" };
export const dynamic = "force-dynamic";

export default async function Claim() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const email = (data?.claims?.email as string | undefined) ?? null;
  if (data?.claims?.sub && (await isPending(data.claims as never))) redirect("/verify-2step?next=/claim");
  if (!data?.claims?.sub) {
    return (
      <AuthFrame title="Link your student record" sub="Students: first sign in with the email your institution has for you.">
        <p className="text-[13.5px] text-cx-text-2">Sign in with Google or Microsoft using that email, then come back here with your roll number and the code from your placement office.</p>
        <p className="mt-4"><Link href="/login?next=/claim" className={btnPrimary}>Sign in</Link></p>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Link your student record" sub={email ? `Signed in as ${email}` : undefined}>
      <ActionForm action={claimRecord} className="space-y-3">
        <div><label htmlFor="roll" className={labelCls}>Roll number</label><input id="roll" name="roll" required maxLength={40} autoComplete="off" className={inputCls} /></div>
        <div><label htmlFor="code" className={labelCls}>Code from the placement office</label><input id="code" name="code" required maxLength={12} autoComplete="one-time-code" className={`${inputCls} font-mono uppercase tracking-widest`} /></div>
        <Submit className={`${btnPrimary} w-full`} pending="Checking">Link my record</Submit>
      </ActionForm>
      <p className="mt-4 text-[12.5px] text-cx-muted">
        The email you signed in with must be the one on your institution record. Five wrong tries in an hour lock this for a while. No code? Ask your placement office.
      </p>
      <form action="/auth/signout" method="post" className="mt-3"><button className={linkCls}>Sign in with another account</button></form>
    </AuthFrame>
  );
}
