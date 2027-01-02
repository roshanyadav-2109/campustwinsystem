import { NextResponse, after, type NextRequest } from "next/server";
import { createAuthClient } from "@/lib/supabase/server";
import { logSignInAttempt } from "@/lib/access-log";
import { APP_COOKIE, APP_LOGIN } from "@/lib/app-host";

const REASONS = new Set(["google_not_registered"]);

// Ends the session and returns to the login page, with a known reason to show.
// Used when someone is signed in but their login no longer has a school record
// behind it, so they aren't bounced between the login page and the dashboard.
export async function GET(request: NextRequest) {
  const supabase = await createAuthClient();
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));
  const uid = (data as { claims?: { sub?: string } } | null)?.claims?.sub ?? null;
  // only this device's session ends (one call); the access-log entry is written after the reply, so it never slows sign-out
  await supabase.auth.signOut({ scope: "local" });
  if (uid) { const h = new Headers(request.headers); after(() => logSignInAttempt({ headers: h }, { ok: true, userId: uid, kind: "sign_out" })); }
  const reason = request.nextUrl.searchParams.get("error");
  const to = new URL(request.cookies.has(APP_COOKIE) ? APP_LOGIN : "/login", request.url);
  if (reason && REASONS.has(reason)) to.searchParams.set("error", reason);
  return NextResponse.redirect(to);
}
