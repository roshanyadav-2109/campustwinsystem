import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import { coreClient } from "@/lib/auth/core-client";
import { safeNext } from "@/lib/safe-next";
import { customHost } from "@/lib/web-address";
import { CODE_RE, handoffId, openHandoff } from "@/core/custom-hosts";

// The last step of "Continue with Google / Microsoft" on an institution's own address (0901): our fixed address signed the
// person in and sent them here with a one-time code. The code is used up (60 s, once, only on this address), the session it
// unlocks is opened here with a cookie for this address only, and the person goes on to the page they asked for.
export async function GET(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const bad = () => NextResponse.redirect(new URL("/login?error=handoff", request.url));
  if (!CODE_RE.test(code) || (await customHost(host))?.product !== "campustwin") return bad();
  const { data } = await coreClient().rpc("web_handoff_take", { p_id: await handoffId(code), p_host: host });
  const h = typeof data === "string" ? await openHandoff(data, code) : null;
  if (!h) return bad();

  const res = NextResponse.redirect(new URL(safeNext(h.next), request.url));
  res.headers.set("cache-control", "no-store");
  res.headers.set("referrer-policy", "no-referrer");
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      // host-only: no domain on an institution's own address
      setAll: (list) => list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
    },
  });
  const { error } = await supabase.auth.setSession({ access_token: h.access_token, refresh_token: h.refresh_token });
  return error ? bad() : res;
}
