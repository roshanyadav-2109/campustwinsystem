import "server-only";
import { after } from "next/server";
import { registerWww } from "@/core/www-hosts";
import { createAdminClient } from "@/lib/supabase/admin";

let last = 0;
/** After the answer is sent: every institution's www address gets its certificate (src/core/www-hosts.ts). Called when one is
 *  created, and as a safety net when the Institutions page opens (at most every 10 minutes per Worker copy). */
export function wwwAddressesLater(now = true) {
  if (!now && Date.now() - last < 600_000) return;
  last = Date.now();
  after(async () => {
    const db = createAdminClient();
    const [s, u] = await Promise.all([db.from("school").select("slug"), db.from("university").select("slug")]);
    await registerWww([...(s.data ?? []), ...(u.data ?? [])].map((x) => x.slug as string | null));
  });
}
