import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { PROOF_COOKIE, secondStepDone } from "@/lib/second-step";

// Next 16 `proxy` (formerly middleware): refreshes the session cookie on every
// request and sends signed-out visitors to the sign-in page.
const PUBLIC = ["/login", "/auth", "/signup", "/brand", "/api/razorpay", "/careers", "/set-password"];
// Signed-in people who have not finished the second step may only open these (the steps themselves, and sign-out under /auth).
// "/" and "/signup" only show pages on GET; anything that changes something needs the second step done.
const BEFORE_SECOND_STEP = ["/login", "/auth", "/brand", "/careers", "/set-password", "/verify-2step", "/setup-2step", "/api/razorpay"];
// Exact paths that are public too: the product page for signed-out visitors, and robots.txt for crawlers.
const PUBLIC_EXACT = ["/", "/robots.txt"];
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

function cookieDomain(host: string | null): string | undefined {
  const h = (host ?? "").split(":")[0].toLowerCase();
  return h === BASE || h.endsWith("." + BASE) ? "." + BASE : undefined;
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const domain = cookieDomain(request.headers.get("host"));

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, domain ? { ...options, domain } : options));
      },
    },
  });

  // Nothing may run between creating the client and getClaims().
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims;
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_EXACT.includes(path) || PUBLIC.some((p) => path === p || path.startsWith(p + "/"));

  if (!signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (path !== "/") url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  // Server-side second step: a password session may not go further until it has passed a passkey or authenticator check.
  if (signedIn) {
    const open = BEFORE_SECOND_STEP.some((p) => path === p || path.startsWith(p + "/")) || path === "/robots.txt"
      || ((path === "/" || path === "/signup") && request.method === "GET");
    if (!open && !(await secondStepDone(data?.claims as Record<string, unknown>, request.cookies.get(PROOF_COOKIE)?.value))) {
      if (path.startsWith("/api/")) return NextResponse.json({ error: "second_step_required" }, { status: 401 });
      const url = request.nextUrl.clone();
      url.pathname = "/verify-2step";
      url.search = "";
      if (request.method === "GET" && path !== "/") url.searchParams.set("next", path + request.nextUrl.search);
      return NextResponse.redirect(url, request.method === "GET" ? 307 : 303);
    }
  }
  if (signedIn && path === "/login") {
    return NextResponse.redirect(new URL("/home", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
