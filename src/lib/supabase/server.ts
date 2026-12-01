import { createServerClient } from "@supabase/ssr";
import { createClient as createDataClient } from "@supabase/supabase-js";
import { cache } from "react";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import { cookies, headers } from "next/headers";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import type { DatabaseWithAreas as Database } from "@/lib/database.areas";
import { institutionHeaders } from "@/lib/host-slug";
import { rawFetch } from "@/lib/supabase/raw-fetch";
import { DEVICE_COOKIE, SECOND_STEP_COOKIE, deviceHash, secondStepPending } from "@/lib/auth/two-step";

// Server Supabase clients (RSC, Server Actions, Route Handlers). cookies() is async in Next 16.
//
// CPU matters here (the free Workers plan allows 10 ms a request): the cookie session is read and
// decoded once per request, data queries carry that access token directly (the database checks it),
// and a verified token's claims are kept in memory until it expires, so the signature is checked
// once per token rather than several times on every page.

/** The full auth client: signs in and out, refreshes and writes the session cookie. */
export async function createAuthClient() {
  const cookieStore = await cookies();
  const host = (await headers()).get("host");
  const domain = cookieDomainForHost(host);
  return createServerClient<Database>(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      // Every call says which institution's website it came from (0078).
      global: { headers: institutionHeaders(host), fetch: rawFetch },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          // In pure Server Components cookie writes throw; the proxy refreshes
          // the session, so this is safe to swallow.
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, domain ? { ...options, domain } : options),
            );
          } catch {
            /* called from a Server Component — ignore */
          }
        },
      },
    },
  );
}

// One read of the session cookie per request (refreshing it first if it has expired, as before).
const requestAuth = cache(async () => {
  const auth = await createAuthClient();
  const { data } = await auth.auth.getSession();
  const host = (await headers()).get("host");
  const raw = data.session?.access_token ?? null;
  // A password session that still owes its second step reads nothing: no token goes to the data client, so every
  // server action, route and page runs as nobody (the proxy redirects first; this is the second lock, and the
  // database the third, 0291). See src/lib/auth/two-step.ts.
  const pending = raw ? await secondStepPending(raw, (await cookies()).get(SECOND_STEP_COOKIE)?.value) : false;
  return { auth, token: pending ? null : raw, host, pending };
});

/** Signed in with a password but the second step is not done yet. */
export async function owesSecondStep(): Promise<boolean> { return (await requestAuth()).pending; }

/** The signed-in person's data client: queries run as them (row security applies), with the
 *  institution header. One client per request. It has no `auth` namespace: use createAuthClient()
 *  to sign in or out, and getVerifiedClaims() for who is signed in. */
export const createClient = cache(async () => {
  const { token, host } = await requestAuth();
  // the named device (0298): the database puts its name on this person's access-log rows
  const dev = token ? (await cookies()).get(DEVICE_COOKIE)?.value : undefined;
  return createDataClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    accessToken: async () => token,
    global: { headers: { ...institutionHeaders(host), ...(dev ? { "x-campustwin-device": await deviceHash(dev) } : {}) }, fetch: rawFetch },
  });
});

// Verified claims by access token, for this Worker copy, until the token expires.
type Claims = Record<string, unknown> & { sub?: string; exp?: number; email?: string };
const VERIFIED = new Map<string, { claims: Claims; exp: number }>();

/** Claims of the signed-in person's token, its signature verified (once per token per Worker copy). */
export const getVerifiedClaims = cache(async (): Promise<Claims | null> => {
  const { auth, token } = await requestAuth();
  if (!token) return null;
  const now = Date.now() / 1000;
  const hit = VERIFIED.get(token);
  if (hit && hit.exp > now + 5) return hit.claims;
  const { data } = await auth.auth.getClaims();
  const claims = (data?.claims ?? null) as Claims | null;
  if (claims && typeof claims.exp === "number") {
    if (VERIFIED.size >= 500) for (const [k, v] of VERIFIED) if (v.exp <= now || VERIFIED.size >= 500) VERIFIED.delete(k);
    VERIFIED.set(token, { claims, exp: claims.exp });
  }
  return claims;
});
