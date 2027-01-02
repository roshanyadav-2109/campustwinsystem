import { createServerClient } from "@supabase/ssr";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";
import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";
import { talkHostLabel, talkLabelOf } from "@/lib/talk-host";
import { APP_COOKIE, APP_LOGIN, APP_SLUG } from "@/lib/app-host";
import { slugFromHost } from "@/lib/host-slug";
import { DEVICE_OK_COOKIE, SECOND_STEP_COOKIE, decodeClaims, deviceOk, secondStepPending } from "@/lib/auth/two-step";

// Next 16 renamed `middleware` -> `proxy`. Runs before render: refreshes the
// Supabase session cookie and gates unauthenticated users to /login.
// Access tokens already verified in this Worker copy, with their expiry (seconds).
const VERIFIED = new Map<string, number>();

const PUBLIC_PATHS = ["/login", "/auth", "/verify", "/set-password", "/api/notifications/dispatch", "/api/cron/files/purge", "/files", "/api/payments/webhook", "/api/payments/razorpay", "/api/payments/return", "/api/payments/back", "/pay", "/opac", "/policies", "/survey", "/parent-join", "/api/v1", "/api/lead-intake",
  // a customer's own quote (1003): the link is the first key, the email proof the second
  "/q", "/api/billing/razorpay",
  // the demo environment's one-click sign-in page (src/app/sandbox; a 404 on live builds, where this flag is never set)
  // and the investor demo's sign-in and switching (src/app/demo-switch), the same
  ...(process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? ["/sandbox", "/demo-switch"] : [])];

// The investor demo's own address (demo builds only): every page of demo.<base> signs the visitor in (src/app/demo-switch).
const DEMO_HOST = process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? `demo.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}` : null;

// The pages where a password session passes (or sets up) its second step, chooses its PIN instead (1062), and signing out.
const STEP_PATHS = ["/setup-2step", "/verify-2step", "/two-step", "/auth/signout", "/pin"];

// The session cookie as @supabase/ssr writes it (one cookie or numbered chunks, "base64-" + base64url JSON),
// read without building a client. Any surprise returns null and the full path below runs instead.
const AUTH_COOKIE = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
function cookieSession(request: NextRequest): { token: string; expiresAt: number } | null {
  try {
    let raw = request.cookies.get(AUTH_COOKIE)?.value;
    if (raw == null) {
      const parts: string[] = [];
      for (let i = 0; i < 10; i++) { const v = request.cookies.get(`${AUTH_COOKIE}.${i}`)?.value; if (v == null) break; parts.push(v); }
      if (!parts.length) return null;
      raw = parts.join("");
    }
    if (raw.startsWith("base64-")) {
      const b64 = raw.slice(7).replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
      raw = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    }
    const s = JSON.parse(raw) as { access_token?: string; expires_at?: number };
    return typeof s.access_token === "string" && typeof s.expires_at === "number" ? { token: s.access_token, expiresAt: s.expires_at } : null;
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  if (DEMO_HOST && (request.headers.get("host") ?? "").split(":")[0].toLowerCase() === DEMO_HOST && request.nextUrl.pathname !== "/demo-switch") {
    const url = request.nextUrl.clone();
    url.pathname = "/demo-switch";
    return NextResponse.redirect(url);
  }
  // Design pages (local development only): sample data, no sign-in and no database, so the owner can design fast
  if (process.env.NODE_ENV !== "production" && request.nextUrl.pathname.startsWith("/design")) return NextResponse.next();
  // Fast path (most requests): a session that is not about to expire, whose token this Worker copy has
  // already verified, needs no refresh and no Supabase client.
  const quick = cookieSession(request);
  if (quick && quick.expiresAt > Date.now() / 1000 + 120 && (VERIFIED.get(quick.token) ?? 0) > Date.now() / 1000 + 5) {
    return await route(request, true, NextResponse.next({ request }), quick.token);
  }

  let response = NextResponse.next({ request });
  const cookieDomain = cookieDomainForHost(request.headers.get("host"));

  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, cookieDomain ? { ...options, domain: cookieDomain } : options),
          );
        },
      },
    },
  );

  // IMPORTANT: do not run code between createServerClient and the auth calls below.
  // getClaims verifies the JWT against the project's published signing key
  // (cached in memory), so it costs no round trip to the auth server — unlike
  // getUser(), which added one full trip to every page.
  // getSession() refreshes an expired session through the cookie adapter above; a token whose
  // signature was already checked in this Worker copy is not checked again (CPU, free plan).
  const { data: sess } = await supabase.auth.getSession();
  const token = sess.session?.access_token ?? null;
  let user: object | null = null;
  if (token) {
    const hit = VERIFIED.get(token);
    if (hit && hit > Date.now() / 1000 + 5) user = { ok: true };
    else {
      const { data } = await supabase.auth.getClaims();
      const claims = data?.claims ?? null;
      user = claims;
      if (claims && typeof claims.exp === "number") {
        if (VERIFIED.size >= 500) VERIFIED.clear();
        VERIFIED.set(token, claims.exp);
      }
    }
  }

  return await route(request, !!user, response, token);
}

// Where a request goes once it is known whether someone is signed in.
async function route(request: NextRequest, signedIn: boolean, response: NextResponse, token: string | null) {
  const user = signedIn;
  const path = request.nextUrl.pathname;
  // Email + password sessions owe a second step (passkey or authenticator code) before anything but the pages that
  // collect it (src/lib/auth/two-step.ts). Google / Microsoft sessions never do.
  const owes = user && token ? await secondStepPending(token, request.cookies.get(SECOND_STEP_COOKIE)?.value) : false;
  // A session whose device is not registered yet (named devices, 0298) stops at /device/check on the app's own pages:
  // it registers this browser and, for a new one, asks for its name. Page loads only, never fetches or actions.
  if (user && token && !owes && request.method === "GET" && /^\/(dashboard|console|fingerprint|devices)(\/|$)/.test(path)
      && !request.headers.get("rsc") && (request.headers.get("accept") ?? "").includes("text/html")) {
    const c = decodeClaims(token);
    if (c && !(await deviceOk(request.cookies.get(DEVICE_OK_COOKIE)?.value, c.session_id))) {
      const url = request.nextUrl.clone();
      url.pathname = "/device/check";
      url.search = "";
      url.searchParams.set("next", path + request.nextUrl.search);
      return NextResponse.redirect(url);
    }
  }
  // TALK's own site (talk<short>.campustwin.org): only TALK's pages, at clean paths
  const host = request.headers.get("host");
  if (owes && !STEP_PATHS.some((p) => path === p || path.startsWith(p + "/"))) {
    const isPublicPath = path === "/" || PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));
    if (path.startsWith("/api/") && !isPublicPath) return NextResponse.json({ error: "Second step required" }, { status: 401 });
    if (!isPublicPath || path === "/login") {
      const url = request.nextUrl.clone();
      url.pathname = "/verify-2step";
      url.search = "";
      if (path !== "/login") url.searchParams.set("next", path + request.nextUrl.search);
      else if (request.nextUrl.searchParams.get("next")) url.searchParams.set("next", request.nextUrl.searchParams.get("next")!);
      return NextResponse.redirect(url);
    }
  }
  if (talkLabelOf(host) && (await talkHostLabel(host))) return talkRoute(request, user, response);
  if (path === "/talk-host" || path.startsWith("/talk-host/")) return NextResponse.redirect(new URL("/dashboard", request.url));
  // "/" is public: the root page shows a university landing on a university host,
  // or redirects to /dashboard elsewhere (which the proxy then gates as usual).
  const isPublic = path === "/" || PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  // Signed out: go to login, remembering the whole link (filters included) so a
  // shared link opens exactly that page once they have signed in.
  if (!user && !isPublic) {
    // a phone that signs in at the app's address, whose sign-in has run out: back to that address, not one institution's page
    if (path === "/dashboard" && request.cookies.has(APP_COOKIE) && ![APP_SLUG, "console"].includes(slugFromHost(host) ?? "console")) return NextResponse.redirect(APP_LOGIN);
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  // Already signed in but on the login page: straight on to where they were going.
  if (user && path === "/login") {
    const target = safeNext(request.nextUrl.searchParams.get("next"));
    return NextResponse.redirect(new URL(target, request.url));
  }

  return response;
}

// On a TALK address: "/" is the thread list, "/t/<id>" a thread, "/settings" its settings, "/login" its sign-in page.
// Sign-in itself (/auth) and files pass through; anything else (the ERP's pages) goes back to "/". Signed out, every
// page asks to sign in first, so no post is ever shown to someone signed out.
function talkRoute(request: NextRequest, user: boolean, response: NextResponse) {
  const path = request.nextUrl.pathname;
  if (path.startsWith("/auth/") || path === "/setup-2step" || path === "/verify-2step" || path.startsWith("/set-password/") || path.startsWith("/api/") || path.startsWith("/_next/") || /\.[a-z0-9]{2,5}$/i.test(path)) return response;
  // TALK's screens (one app at /talk-host/[[...path]]): topics, a topic, a space, a doubt, and the named screens
  const target = path === "/" ? "/talk-host"
    : path === "/login" ? "/talk-host/login"
    : /^\/(t|s|d)\/\d{1,12}$/.test(path) || /^\/(activity|bookmarks|people|find|me|insights|settings|w|w\/mentions|w\/insights)$/.test(path) ? "/talk-host" + path
    : null;
  if (!target) return NextResponse.redirect(new URL("/", request.url));
  if (!user && path !== "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (user && path === "/login") return NextResponse.redirect(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url));
  const rewritten = NextResponse.rewrite(new URL(target + request.nextUrl.search, request.url), { request });
  for (const c of response.cookies.getAll()) rewritten.cookies.set(c);
  return rewritten;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)"],
};
