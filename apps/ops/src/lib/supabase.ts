import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import type { DatabaseWithAreas as Database } from "@/lib/database.areas";
import { DEVICE_COOKIE, KEY_RE, deviceHash } from "@/lib/device";
import { TABLET_COOKIE } from "@/lib/device-signin";

// Connection details come only from the environment, so a build can never silently point at the wrong project.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

import { ORG_COOKIE, SLUG_RE } from "@/lib/supabase-names";
export { ORG_COOKIE, SLUG_RE };

// One session across every product on the base domain (ops.campustwin.org, snm.campustwin.org ...).
export function cookieDomainForHost(host: string | null | undefined): string | undefined {
  if (!host) return undefined;
  const h = host.split(":")[0].toLowerCase();
  return h === BASE || h.endsWith("." + BASE) ? "." + BASE : undefined;
}

// The signed-in person's client on the CampusTwin data (public schema). Row security decides everything.
// The chosen institution goes with every call as x-campustwin-school, exactly as on <slug>.campustwin.org: the database
// (public.requested_school_id) honours it only where the person is a member, so current_school_id() is that campus.
// University central admins keep their own campus switch (profile.active_campus_id); the header does not change it.
export async function createClient() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) throw new Error("Supabase connection is not configured");
  const cookieStore = await cookies();
  // a registered tablet keeps its session on this address only (0986)
  const domain = cookieStore.has(TABLET_COOKIE) ? undefined : cookieDomainForHost((await headers()).get("host"));
  const h: Record<string, string> = {};
  const dev = cookieStore.get(DEVICE_COOKIE)?.value ?? "";
  if (KEY_RE.test(dev)) h["x-campustwin-device"] = await deviceHash(dev);
  const org = (cookieStore.get(ORG_COOKIE)?.value ?? "").toLowerCase();
  if (SLUG_RE.test(org)) h["x-campustwin-school"] = org;
  return createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: h },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, domain ? { ...options, domain } : options));
        } catch {
          /* Server Component: the proxy refreshes the session instead */
        }
      },
    },
  });
}
