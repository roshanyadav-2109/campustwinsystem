import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { serviceClient, GOOGLE_ON, MICROSOFT_ON } from "@/lib/service";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, btnGhost } from "@/components/ui";
import { joinProvider, joinPassword, joinAccept } from "./actions";

export const metadata = { title: "Recruiter invitation" };
export const dynamic = "force-dynamic";

type Peek = { institution: string; company: string; email_hint: string; status: string; expires_at: string } | null;

export default async function Join({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ok = /^rinv_[0-9a-f]{48}$/.test(token);
  const { data } = ok ? await serviceClient("plc").rpc("recruiter_invite_peek", { p_token: token }) : { data: null };
  const p = data as Peek;
  if (!p || p.status !== "pending") {
    return (
      <AuthFrame title="This invitation does not work" sub={p?.status === "accepted" ? "It has already been accepted. Sign in to open your recruiter pages." : "It has expired or been withdrawn. Ask the placement office for a new one."}>
        <Link href="/login" className="text-[13.5px] font-medium text-cx-link hover:underline">Go to sign in</Link>
      </AuthFrame>
    );
  }
  const db = await createClient();
  const { data: c } = await db.auth.getClaims();
  const hidden = <input type="hidden" name="token" value={token} />;

  if (c?.claims?.sub) {
    return (
      <AuthFrame wide title={`Recruit at ${p.institution}`} sub={`${p.institution} has invited ${p.email_hint} to recruit for ${p.company}. You are signed in as ${String(c.claims.email ?? "")}.`}>
        <ActionForm action={joinAccept}>{hidden}<Submit className={`${btnPrimary} w-full`} pending="Accepting">Accept the invitation</Submit></ActionForm>
        <p className="text-[12.5px] leading-5 text-cx-muted">You will see only the drives the placement office opens to {p.company}, and only students who agreed to share their details for that drive.</p>
        <form action="/auth/signout" method="post"><button className="text-[12.5px] text-cx-muted hover:underline">Sign in with another account</button></form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame wide title={`Recruit at ${p.institution}`} sub={`${p.institution} has invited ${p.email_hint} to recruit for ${p.company}. Sign in with that email to accept. Google or Microsoft is quickest; it confirms the email belongs to you.`}>
      <ActionForm action={joinProvider} className="space-y-2">
        {hidden}
        {GOOGLE_ON() && <button name="method" value="google" className={`${btnGhost} w-full`}>Continue with Google</button>}
        {MICROSOFT_ON() && <button name="method" value="microsoft" className={`${btnGhost} w-full`}>Continue with Microsoft</button>}
      </ActionForm>
      <ActionForm action={joinPassword} className="space-y-2 border-t border-cx-line pt-4">
        {hidden}
        <p className="text-[13px] leading-5 text-cx-text-2">No Google or Microsoft account on that email? Set a password instead. You will also set up a code from an authenticator app.</p>
        <Submit className={`${btnPrimary} w-full`} pending="Preparing">Set a password</Submit>
      </ActionForm>
      <p className="text-[12.5px] leading-5 text-cx-muted">Already have a login for this email? <Link href={`/login?next=${encodeURIComponent(`/join/${token}`)}`} className="font-medium text-cx-link hover:underline">Sign in</Link>.</p>
    </AuthFrame>
  );
}
