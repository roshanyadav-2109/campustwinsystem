import { createClient } from "@/lib/supabase";
import { btnPrimary } from "@/components/ui";
import { AuthFrame } from "@/components/auth-frame";

export const metadata = { title: "No access" };
export const dynamic = "force-dynamic";

export default async function NoAccess() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const email = (data?.claims?.email as string | undefined) ?? null;
  return (
    <AuthFrame title="No institution to open">
      {email && <p className="break-words text-[14px] text-cx-text-2">Signed in as <b className="font-medium text-cx-text">{email}</b></p>}
      <p className="text-[14px] leading-6 text-cx-text-2">Office staff: ask your admissions head to add your account. Applicants: use the link on the college&apos;s website.</p>
      <form action="/auth/signout" method="post">
        <button className={`${btnPrimary} !h-11 w-full !text-[15px]`}>Sign in with another account</button>
      </form>
    </AuthFrame>
  );
}
