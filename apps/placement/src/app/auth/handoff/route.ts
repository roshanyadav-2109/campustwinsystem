import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { coreService } from "@/lib/auth/service";
import { customHost } from "@/lib/web-address";
import { CODE_RE, PUBLIC_SUPABASE, handoffId, openHandoff } from "@/lib/custom-hosts";

// The last step of "Continue with Google / Microsoft" on an organisation's own Placement address (0901): our fixed sign-in
// address signed the person in and sent them here with a one-time code (60 s, once, only on this address). The session it
// unlocks is opened with a cookie for this address only.
export async function GET(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const bad = () => NextResponse.redirect(new URL("/login?error=handoff", request.url));
  if (!CODE_RE.test(code) || (await customHost(host))?.product !== "placement") return bad();
  const { data } = await coreService().rpc("web_handoff_take", { p_id: await handoffId(code), p_host: host });
  const h = typeof data === "string" ? await openHandoff(data, code) : null;
  if (!h) return bad();

  const next = h.next.startsWith("/") && !h.next.startsWith("//") && !h.next.startsWith("/\\") && !h.next.startsWith("/login") ? h.next : "/home";
  const res = NextResponse.redirect(new URL(next, request.url));
  res.headers.set("cache-control", "no-store");
  res.headers.set("referrer-policy", "no-referrer");
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL || PUBLIC_SUPABASE.url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || PUBLIC_SUPABASE.anon, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      // host-only: no domain on an organisation's own address
      setAll: (list) => list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
    },
  });
  const { error } = await supabase.auth.setSession({ access_token: h.access_token, refresh_token: h.refresh_token });
  return error ? bad() : res;
}
