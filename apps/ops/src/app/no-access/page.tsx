import { createClient } from "@/lib/supabase";
import { btnGhost } from "@/components/ui";
import { Frame } from "../two-step/shared";

export const metadata = { title: "No access" };
export const dynamic = "force-dynamic";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// Signed in, but not campus operations staff (students, parents, teachers without an Operations role).
// The database refuses them too (0314: no unit, no head area, no rows); this page only says so kindly.
export default async function NoAccess() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const email = (data?.claims?.email as string | undefined) ?? null;
  // their own institution's CampusTwin address (row security shows only the current campus)
  const { data: school } = data?.claims ? await db.from("school").select("slug").limit(1).maybeSingle() : { data: null };
  const home = (school as { slug?: string } | null)?.slug;
  return (
    <Frame title="Operations is for campus operations staff" sub={`${email ? `You are signed in as ${email}. ` : ""}Students, parents and teachers use CampusTwin. If you run a hostel, mess, library, gate, store or the buses, ask your office to add you to that unit.`}>
      <div className="flex flex-wrap gap-2">
        <a href={home ? `https://${home}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/dashboard` : `https://${BASE}`} className={btnGhost}>Open CampusTwin</a>
        <form action="/auth/signout" method="post"><button className={btnGhost}>Sign in with another account</button></form>
      </div>
    </Frame>
  );
}
