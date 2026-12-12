import { getVerifiedClaims } from "@/lib/supabase/server";
import { isSupportOfficerEmail } from "@/lib/owner";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

/** Is the signed-in login a CampusTwin support officer (company side, 0265)? */
export async function isSupportLogin(): Promise<boolean> {
  const email = (await getVerifiedClaims())?.email;
  return typeof email === "string" && !!email && (await isSupportOfficerEmail(email));
}

// Shown on an institution's website to a CampusTwin support officer without a live "can make changes"
// grant there (0273). Read-only access stays in the company console.
export function SupportNoAccess() {
  return (
    <main className="mx-auto max-w-lg px-6 py-16">
      <h1 className="text-[22px] font-semibold text-ink-900">No support access to change things here</h1>
      <p className="mt-2 text-[14px] text-ink-700">
        To work on this institution&apos;s website (setup, roles, data import), its Head or IT coordinator must grant
        CampusTwin Support access with &quot;can make changes&quot; in Settings → Support access. The access may also have
        ended or been withdrawn. Read-only access opens in the company console.
      </p>
      <p className="mt-6 flex gap-4 text-[13px]">
        <a href={`https://console${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/console`} className="font-medium text-[#2a5ee0] hover:underline">Open the console</a>
        <a href="/auth/signout" className="font-medium text-[#2a5ee0] hover:underline">Sign out</a>
      </p>
    </main>
  );
}
