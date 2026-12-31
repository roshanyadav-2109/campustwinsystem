import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { maybePending } from "@/lib/auth/gate";
import { DEVICE_COOKIE, DEVICE_OK_COOKIE, KEY_RE, NAME_PATH, newDeviceKey, deviceHash, makeDeviceOk, deviceOkValid, parseUa } from "@/lib/device";

// Next 16 `proxy` (formerly middleware): refreshes the session cookie on every
// request and sends signed-out visitors to the sign-in page.
// Public paths carry their own checks (token, API key, shared secret, or nothing at all because they show public pages):
//   /claim (a student claims their record: roll number + office code, throttled), /join (a recruiter opens an office invitation:
//   one-time token), /apply (public drive registration: office-controlled code, package C), /v (offer-letter verification: token,
//   package D), /t (training-certificate check: token, package E), /api/v1 (open API: API key, package E), /api/ics (calendar files: signed link). Add a path here only with its own check.
// /api/webhooks/relay: shared secret from the database (review 1, M6).
const PUBLIC = ["/login", "/auth", "/set-password", "/signup", "/claim", "/join", "/apply", "/v", "/t", "/api/v1", "/api/ics", "/api/webhooks/relay"];
// Signed in with a password but the second step is still owed: only these pages open.
const SECOND_STEP = ["/verify-2step", "/setup-2step"];
// Students and recruiters are registered as devices too, but only the placement office must name its computers.
const OFFICE = ["/office", "/settings", "/console", "/devices"];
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
  const res = await inner(request, devKey);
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
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(p + "/"));

  if (!signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (path !== "/") url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (signedIn && path === "/login") {
    return NextResponse.redirect(new URL("/home", request.url));
  }
  // A password session must pass its second step before any page, action or route opens (server code checks again).
  if (signedIn && !isPublic && !SECOND_STEP.some((p) => path === p) && maybePending(data?.claims as never)) {
    const url = request.nextUrl.clone();
    url.pathname = "/verify-2step";
    url.search = "";
    if (path !== "/" && !path.startsWith("/_next")) url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  // Named devices: every new computer is registered; the placement office names it once before its pages open.
  const claims = data?.claims as { sub?: string; session_id?: string } | undefined;
  if (signedIn && !isPublic && !path.startsWith("/api/") && !SECOND_STEP.includes(path) && path !== "/" && claims?.sub && claims.session_id) {
    const hash = await deviceHash(devKey);
    if (!(await deviceOkValid(request.cookies.get(DEVICE_OK_COOKIE)?.value, claims.session_id, hash))) {
      const named = await registerDevice(request, claims.sub, claims.session_id, hash);
      if (named === false && path !== NAME_PATH && OFFICE.some((p) => path === p || path.startsWith(p + "/"))) {
        const url = request.nextUrl.clone();
        url.pathname = NAME_PATH;
        url.search = "";
        if (request.method === "GET") url.searchParams.set("next", path + request.nextUrl.search);
        return NextResponse.redirect(url, request.method === "GET" ? 307 : 303);
      }
      if (named === true) {
        const ok = await makeDeviceOk(claims.session_id, hash);
        if (ok) response.cookies.set(DEVICE_OK_COOKIE, ok, { httpOnly: true, secure: !!domain || request.nextUrl.protocol === "https:", sameSite: "lax", path: "/", maxAge: 30 * 86400, ...(domain ? { domain } : {}) });
      }
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
