import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { secondStepDone, claimInfo } from "@/lib/second-step";
import { ORG_COOKIE, SLUG_RE } from "@/lib/supabase-names";
import { TABLET_COOKIE, TABLET_KIND_COOKIE, START, tabletPathOk, type TabletKind } from "@/lib/device-signin";
import { DEVICE_COOKIE, DEVICE_OK_COOKIE, KEY_RE, NAME_PATH, newDeviceKey, deviceHash, makeDeviceOk, deviceOkValid, parseUa } from "@/lib/device";

// Next 16 `proxy` (formerly middleware): refreshes the session cookie on every
// request and sends signed-out visitors to the sign-in page.
// /api/gps: bus GPS devices (package C) authenticate with their own hashed token, never a session. /api/v1: the open API (an API token).
const PUBLIC = ["/login", "/auth", "/api/gps", "/device", "/api/v1"];
// Signed-in people who have not finished the second step may only open these (the steps themselves, and sign-out under /auth).
// "/" only redirects on GET; anything that changes something needs the second step done.
const BEFORE_SECOND_STEP = ["/login", "/auth", "/verify-2step", "/setup-2step", "/api/gps", "/device", "/api/v1"];
// Exact paths that are public too: "/" (sends people to sign-in or home), and robots.txt for crawlers.
const PUBLIC_EXACT = ["/", "/robots.txt"];
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

function cookieDomain(host: string | null): string | undefined {
  const h = (host ?? "").split(":")[0].toLowerCase();
  return h === BASE || h.endsWith("." + BASE) ? "." + BASE : undefined;
}

// Registers this browser as a device of the signed-in login (core.device_register). null = the call failed (let the
// person in rather than lock the office out over a database hiccup); otherwise whether the device already has a name.
async function registerDevice(request: NextRequest, userId: string, sessionId: string, hash: string): Promise<boolean | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  const h = request.headers;
  const ua = h.get("user-agent") ?? "";
  const { browser, os } = parseUa(ua);
  const ip = h.get("cf-connecting-ip") ?? (h.get("x-forwarded-for") ?? "").split(",")[0].trim();
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/device_register`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Content-Profile": "core" },
      body: JSON.stringify({ p_user: userId, p_key_hash: hash, p_session: sessionId || null, p_ip: ip || null,
        p_ua: ua, p_browser: browser, p_os: os, p_city: h.get("cf-ipcity"), p_region: h.get("cf-region") }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { name?: string | null; needs_name?: boolean };
    return !!j?.name || j?.needs_name === false;   // a personal login (student, parent, teacher, HoD) is never asked to name the computer (1011)
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  // the device cookie is made here, on the first request from a browser
  let devKey = request.cookies.get(DEVICE_COOKIE)?.value ?? "";
  const fresh = !KEY_RE.test(devKey);
  if (fresh) { devKey = newDeviceKey(); request.cookies.set(DEVICE_COOKIE, devKey); }
  // ?org=<institution address> (links from CampusTwin, the sign-in page) chooses the institution for Operations. Only the
  // shape is checked here; the database honours it only where the person is a member.
  const org = (request.nextUrl.searchParams.get("org") ?? "").toLowerCase();
  const pickOrg = SLUG_RE.test(org) && request.cookies.get(ORG_COOKIE)?.value !== org;
  if (pickOrg) request.cookies.set(ORG_COOKIE, org);
  const res = await inner(request, devKey);
  if (pickOrg) {
    res.cookies.set(ORG_COOKIE, org, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  if (fresh) {
    const domain = cookieDomain(request.headers.get("host"));
    res.cookies.set(DEVICE_COOKIE, devKey, { httpOnly: true, secure: !!domain || request.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: 5 * 365 * 86400, ...(domain ? { domain } : {}) });
  }
  return res;
}

async function inner(request: NextRequest, devKey: string) {
  // the page asked for, for the feature switches (src/lib/features.ts); always written here, so a browser cannot choose it
  request.headers.set("x-page", request.nextUrl.pathname);
  let response = NextResponse.next({ request });
  // a registered tablet keeps its session on this address only (never shared with the other products)
  const tablet = request.cookies.has(TABLET_COOKIE);
  const domain = tablet ? undefined : cookieDomain(request.headers.get("host"));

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
    const org = (request.nextUrl.searchParams.get("org") ?? "").toLowerCase();
    if (SLUG_RE.test(org)) url.searchParams.set("org", org);
    return NextResponse.redirect(url);
  }
  // A tablet session (0986) opens only the screens of its kind; anything else goes to its start page. The database limits the data too.
  const info = signedIn ? claimInfo(data?.claims as Record<string, unknown>) : null;
  if (info?.device) {
    const kind = request.cookies.get(TABLET_KIND_COOKIE)?.value;
    if (path === "/" || path === "/home") return NextResponse.redirect(new URL(kind && kind in START ? START[kind as TabletKind] : "/device", request.url));
    if (!tabletPathOk(kind, path) && !path.startsWith("/api/")) return NextResponse.redirect(new URL(kind && kind in START ? START[kind as TabletKind] : "/device", request.url));
    return response;
  }
  // Server-side second step: a password session may not go further until it has passed an authenticator-app check.
  if (signedIn) {
    const open = BEFORE_SECOND_STEP.some((p) => path === p || path.startsWith(p + "/")) || path === "/robots.txt"
      || (path === "/" && request.method === "GET");
    if (!open && !secondStepDone(data?.claims as Record<string, unknown>)) {
      if (path.startsWith("/api/")) return NextResponse.json({ error: "second_step_required" }, { status: 401 });
      const url = request.nextUrl.clone();
      url.pathname = "/verify-2step";
      url.search = "";
      if (request.method === "GET" && path !== "/") url.searchParams.set("next", path + request.nextUrl.search);
      return NextResponse.redirect(url, request.method === "GET" ? 307 : 303);
    }
  }
  // Named devices: every Operations login is an office or position login, so each new computer must be named before anything opens.
  if (signedIn && !path.startsWith("/api/") && !BEFORE_SECOND_STEP.some((p) => path === p || path.startsWith(p + "/")) && path !== "/robots.txt" && path !== "/") {
    const i = claimInfo(data?.claims as Record<string, unknown>);
    if (i.sessionId) {
      const hash = await deviceHash(devKey);
      if (!(await deviceOkValid(request.cookies.get(DEVICE_OK_COOKIE)?.value, i.sessionId, hash))) {
        const named = await registerDevice(request, i.userId, i.sessionId, hash);
        if (named === false && path !== NAME_PATH) {
          const url = request.nextUrl.clone();
          url.pathname = NAME_PATH;
          url.search = "";
          if (request.method === "GET") url.searchParams.set("next", path + request.nextUrl.search);
          return NextResponse.redirect(url, request.method === "GET" ? 307 : 303);
        }
        if (named === true) {
          const ok = await makeDeviceOk(i.sessionId, hash);
          if (ok) response.cookies.set(DEVICE_OK_COOKIE, ok, { httpOnly: true, secure: !!domain || request.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: 30 * 86400, ...(domain ? { domain } : {}) });
        }
      }
    }
  }
  if (signedIn && (path === "/login" || path === "/") && request.method === "GET") {
    return NextResponse.redirect(new URL("/home", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
