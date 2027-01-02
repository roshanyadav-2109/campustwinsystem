import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { APP_COOKIE, appCookieOptions, oncePerInstitution, siteOf, type Mine } from "@/lib/app-host";

// After signing in at the app's address: one institution opens by itself; a person in several picks one (/open/choose), and
// ?to=<slug> opens the one picked. Only the person's own institutions, as the database lists them.
export async function GET(request: NextRequest) {
  const host = request.headers.get("host");
  const go = (to: string) => {
    const res = NextResponse.redirect(new URL(to, request.url));
    res.headers.set("cache-control", "no-store");
    res.cookies.set(APP_COOKIE, "1", appCookieOptions(host));
    return res;
  };
  const { data, error } = await (await createClient()).rpc("my_institutions" as never);
  if (error) return go("/open/choose");   // it asks again and says so if it still fails
  const mine = oncePerInstitution((data ?? []) as Mine[]);
  if (!mine.length) return go("/auth/signout?error=google_not_registered");
  const asked = request.nextUrl.searchParams.get("to");
  const one = asked ? mine.find((m) => m.slug === asked) : mine.length === 1 ? mine[0] : undefined;
  return go(one ? `${siteOf(one.slug)}/dashboard` : "/open/choose");
}
