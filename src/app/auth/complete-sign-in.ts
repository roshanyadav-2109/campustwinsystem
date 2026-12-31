import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeNext } from "@/lib/safe-next";
import { isConsoleEmail, isOwnerEmail } from "@/lib/owner";
import { resolveLogin } from "@/lib/auth/resolve-login";
import { slugFromHost } from "@/lib/host-slug";
import { logSignInAttempt } from "@/lib/access-log";
import { cleanParentCode, redeemForProvider } from "@/lib/auth/parent-code";
import { createClient as createJsClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";
import { coreClient } from "@/lib/auth/core-client";
import { customHost, liveCustomHost } from "@/lib/web-address";
import { sealHandoff, type Product } from "@/core/custom-hosts";
import { PIN_PENDING_COOKIE, readPending, trustPinDevice } from "@/lib/auth/pin";

// The last part of "Continue with Google" and "Continue with Microsoft", shared so
// both match a person to their CampusTwin records in exactly the same way:
//
// Access follows the email on the institutions' records, worked out afresh at
// every sign-in: every staff, parent or student record holding this email, at
// any institution, becomes a membership of one login (see
// src/lib/auth/resolve-login.ts). No record with this email: no entry.

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// pin: a sealed pending device confirmation (src/lib/auth/pin.ts) when this round trip confirms a browser for PIN sign-in
export type SavedSignIn = { state: string; nonce: string; next: string; origin?: string; parent?: string; pin?: string };

// ------------------------------------------------------------------ an institution's own address (0901)
// Google and Microsoft only know our fixed address. On an institution's own address (erp.youruni.ac.in) "Continue with
// Google" first hops to campustwin.org/auth/<provider>/start?back=<that address>; the callback there opens the session
// without keeping it, seals it under a one-time code (60 s, single use, bound to that address, only to an address that is
// registered AND live) and sends the person to <that address>/auth/handoff, which turns the code into the session.

/** On an institution's own address: the redirect to our fixed address that starts the handshake (else null). */
export async function ownAddressHop(request: NextRequest, host: string, provider: "google" | "microsoft" | "zoho"): Promise<NextResponse | null> {
  if (!(await customHost(host))) return null;
  const u = new URL(`https://${BASE}/auth/${provider}/start`);
  for (const k of ["next", "parent", "confirm"]) { const v = request.nextUrl.searchParams.get(k); if (v) u.searchParams.set(k, v); }
  // a device confirmation for PIN sign-in: the pending proof is a cookie of the institution's address, so it rides along (sealed)
  const pc = request.nextUrl.searchParams.get("confirm") === "1" ? request.cookies.get(PIN_PENDING_COOKIE)?.value : null;
  if (pc) u.searchParams.set("pc", pc);
  u.searchParams.set("back", host);
  return NextResponse.redirect(u);
}

/** On our fixed address: the institution's own address to return to (null: none asked; false: not a live CampusTwin address). */
export async function backFromOwnAddress(request: NextRequest): Promise<string | false | null> {
  const asked = request.nextUrl.searchParams.get("back");
  if (!asked) return null;
  return (await liveCustomHost(asked, "campustwin")) ?? false;
}

/** The answer when sign-in is asked for an address that is not (yet) a live one. No redirect: it could point anywhere. */
export function notReady(): NextResponse {
  return new NextResponse("Sign-in isn't ready on this address yet. Use your institution's campustwin.org address for now.", {
    status: 400, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

/** For "Confirm with Google / Microsoft" (?confirm=1): the sealed pending PIN confirmation to carry in the start cookie, from
 *  this address's cookie, or (on our fixed address, hopped from an institution's own address) from the pc parameter.
 *  undefined = not a confirmation; null = a confirmation whose proof is missing or out of date. */
export async function pendingFromStart(request: NextRequest, back: string | null): Promise<string | null | undefined> {
  if (request.nextUrl.searchParams.get("confirm") !== "1") return undefined;
  const v = (back ? request.nextUrl.searchParams.get("pc") : null) ?? request.cookies.get(PIN_PENDING_COOKIE)?.value ?? null;
  return v && (await readPending(v)) ? v : null;
}

/** The live own address (CampusTwin or Placement) the sign-in started from, if it did. */
async function ownOrigin(saved: SavedSignIn): Promise<{ host: string; product: Product } | null> {
  let h = "";
  try { h = new URL(saved.origin ?? "").hostname.toLowerCase(); } catch { return null; }
  const info = await customHost(h, true);
  return info && info.status === "live" ? { host: h, product: info.product } : null;
}
export type SignedIn = { userId: string; kind: "staff" | "guardian" | "student"; schoolId: number };

// Where to send the person back to: the site they started from (saved in the start cookie). Only the base domain and
// its subdomains are trusted. With no cookie (expired, or another browser), the Referer's site if it is one of ours,
// else the apex sign-in, never the console.
export function returnOrigin(saved: SavedSignIn | null, request: NextRequest): string {
  const ours = (o: string | null | undefined) => {
    try {
      const u = new URL(o ?? "");
      const h = u.hostname.toLowerCase();
      if (h === BASE || h.endsWith("." + BASE)) return u.origin;
    } catch { /* ignore */ }
    return null;
  };
  const fromSaved = ours(saved?.origin);
  if (fromSaved) return fromSaved;
  if (saved?.origin) return request.nextUrl.origin;
  const ref = ours(request.headers.get("referer"));
  if (ref && new URL(ref).hostname !== `console${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}`) return ref;
  const here = request.nextUrl.hostname.toLowerCase();
  return here === BASE || here.endsWith("." + BASE) ? `https://${BASE}` : request.nextUrl.origin;
}

/** The site a sign-in started from, kept for a day (the start cookie itself lasts 10 minutes). Set by every start route, the
 *  products' too. Only an address: it opens nothing, and is used only when it is one of our sites or a registered live address. */
export const FROM_COOKIE = "signin_from";

/** Back to the sign-in page the person started from, with what went wrong. Our main address has no sign-in page of its own, so
 *  when nobody can say where they started, a short message is shown instead. */
export async function backToSignIn(code: string, saved: SavedSignIn | null, request: NextRequest): Promise<NextResponse> {
  const from = saved?.origin ? saved : { state: "", nonce: "", next: "/", origin: request.cookies.get(FROM_COOKIE)?.value };
  const own = from.origin ? await ownOrigin(from) : null;
  const to = own ? `https://${own.host}` : returnOrigin(from.origin ? from : null, request);
  if (new URL(to).hostname.toLowerCase() !== BASE || BASE === "localhost") return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(code)}`, to));
  const title = /_expired$/.test(code) ? "That took too long" : /_cancelled$/.test(code) ? "Sign-in was cancelled" : "Sign-in didn't work";
  return new NextResponse(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fff;color:#17181b;font-family:Inter,system-ui,sans-serif;text-align:center"><main style="padding:24px"><h1 style="margin:0;font-size:28px;font-weight:650;letter-spacing:-.02em">${title}</h1><p style="margin:12px 0 0;font-size:16px;color:#5c5e63">Open your sign-in page and try again.</p></main></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

// An ID token straight from the provider's token endpoint over TLS, in exchange
// for our secret, can be read as-is; Supabase checks its signature when it
// opens the session.
export function readClaims<T>(idToken: string): T | null {
  try { return JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as T; } catch { return null; }
}

type Opts = {
  provider: "google" | "azure" | "zoho";
  /** prefix of the error codes the sign-in page shows: google_failed, microsoft_not_registered, ... */
  code: "google" | "microsoft" | "zoho";
  idToken: string;
  email: string;
  name?: string;
  saved: SavedSignIn;
  request: NextRequest;
  cookie: { name: string; path: string; domain?: string };
  /** After a school record's sign-in: e.g. keep the person's own Drive connected. Never blocks the sign-in. */
  after?: (who: SignedIn) => Promise<void>;
};

/** Opens the session for an email Zoho has proven (zoho/callback checked Zoho's answer; the sign-in server itself does not know
 *  Zoho): a one-time token made and used right here, then recorded as opened by an outside account (1180). */
async function openProven(supabase: Pick<SupabaseClient, "auth">, email: string) {
  const none = (message: string) => ({ data: { user: null, session: null }, error: { status: 0, message } });
  const { data: link, error } = await createAdminClient().auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.properties?.hashed_token) return none(`link ${error?.message ?? ""}`);
  const { data: s, error: otp } = await supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  const session = s.session ? (readClaims<{ session_id?: string }>(s.session.access_token)?.session_id ?? null) : null;
  if (otp || !s.user || !session) return none(`otp ${otp?.message ?? ""}`);
  const { data: marked } = await coreClient().rpc("provider_session_mark" as never, { p_session: session, p_user: s.user.id, p_provider: "zoho" } as never);
  const r = marked === true ? await supabase.auth.refreshSession() : null;
  if (!r || r.error || !r.data.session || !r.data.user) { await supabase.auth.signOut(); return none("session not recorded"); }
  return { data: { user: r.data.user, session: r.data.session }, error: null };
}

export async function completeSignIn(o: Opts): Promise<NextResponse> {
  const { saved, request } = o;
  const own = await ownOrigin(saved);
  const back = own ? `https://${own.host}` : returnOrigin(saved, request);
  // for an own address: the session opened here, handed back with a one-time code instead of a cookie on our address
  let opened: { access_token: string; refresh_token: string } | null = null;
  const fail = async (code: string, detail?: string) => {
    if (detail) console.error(`[${o.code}-cb]`, code, detail);
    await logSignInAttempt(request, { ok: false, email: o.email, reason: `${o.code}_${code}`, provider: o.code, origin: saved.origin });
    const res = NextResponse.redirect(new URL(`/login?error=${o.code}_${code}`, back));
    res.cookies.delete(o.cookie);
    return res;
  };
  const done = async (to: string) => {
    if (own) {
      if (!opened) return fail("failed", "no session to hand back");
      const h = await sealHandoff({ ...opened, next: to });
      const { data: put } = await coreClient().rpc("web_handoff_put", { p_id: h.id, p_host: own.host, p_product: own.product, p_sealed: h.sealed });
      if (put !== true) return fail("failed", "hand-back refused");
      const res = NextResponse.redirect(`${back}/auth/handoff?code=${h.code}`);
      res.cookies.delete(o.cookie);
      return res;
    }
    const res = NextResponse.redirect(new URL(to, back));
    res.cookies.delete(o.cookie);
    return res;
  };
  const signIn = async () => {
    if (own) {
      // not kept on our address: a second copy of the session would be refreshed twice and end both
      const supabase = createJsClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const r = o.provider === "zoho" ? await openProven(supabase, o.email) : await supabase.auth.signInWithIdToken({ provider: o.provider, token: o.idToken, nonce: saved.nonce });
      opened = r.data.session ? { access_token: r.data.session.access_token, refresh_token: r.data.session.refresh_token } : null;
      return { supabase, ...r };
    }
    const supabase = await createAuthClient();
    const r = o.provider === "zoho" ? await openProven(supabase, o.email) : await supabase.auth.signInWithIdToken({ provider: o.provider, token: o.idToken, nonce: saved.nonce });
    return { supabase, ...r };
  };

  // Confirming a browser for PIN sign-in (1062): only with the very email whose PIN was typed, and only for that login.
  const pin = saved.pin ? await readPending(saved.pin) : null;
  if (saved.pin && (!pin || pin.e !== o.email)) return fail("device_unconfirmed", pin ? "another email" : "pending proof out of date");

  // A member of our console team, or someone invited to it (1001): no school record required.
  const isOwner = await isOwnerEmail(o.email);
  if (isOwner || (await isConsoleEmail(o.email))) {
    if (pin) return fail("device_unconfirmed", "console login");
    // our own console opens with Google or Microsoft only
    if (o.provider === "zoho") return fail("not_registered", "console login");
    const admin = createAdminClient();
    // Self-signup is disabled on this project, so signInWithIdToken would 422 for
    // a brand-new owner. Provision the auth user via admin first (ignore "already
    // exists"); then the sign-in matches an existing user instead of signing up.
    await admin.auth.admin.createUser({ email: o.email, email_confirm: true, user_metadata: { platform_owner: true } });
    const { error } = await signIn();
    if (error) return fail("failed", `ownersignin ${error.status ?? ""} ${(error.message ?? "").slice(0, 80)}`);
    const nx = safeNext(saved.next);
    // A support officer who signed in on an institution's own website goes on working there (0273: the website
    // itself checks the institution's grant); otherwise the company console.
    let fromInstitution = false;
    try { const sl = slugFromHost(saved.origin ? new URL(saved.origin).hostname : null); fromInstitution = !!sl && sl !== "console"; } catch { fromInstitution = false; }
    return done(nx === "/" ? (!isOwner && fromInstitution ? "/dashboard" : "/console") : nx);
  }

  const admin = createAdminClient();
  // The provider has proven this email. A password login someone made earlier for it (HR, Finance, Desk, Alumni sign-up) is
  // proven now and loses its password, authenticator, passkeys and backup codes, before any record is linked to a login.
  try { await admin.rpc("prove_login_email" as never, { p_email: o.email } as never); } catch { /* never blocks the sign-in */ }
  // A parent sign-up code (0511) carried from /parent-join: the email is proven now, so the code links this login as the
  // child's parent (a guardian record with this email); the usual matching below then finds it.
  const parentCode = cleanParentCode(saved.parent);
  if (parentCode) {
    const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const pc = await redeemForProvider(parentCode, o.email, o.name, ip);
    if (!pc.ok) return fail(`parent_${pc.reason === "throttled" || pc.reason === "used" || pc.reason === "revoked" || pc.reason === "expired" ? pc.reason : "invalid"}`);
  }
  // The institution whose website they started from decides where they open.
  let startSlug: string | null = null;
  try { startSlug = slugFromHost(saved.origin ? new URL(saved.origin).hostname : null); } catch { startSlug = null; }
  const resolved = await resolveLogin(admin, o.email, startSlug, o.name);
  if (!resolved) {
    // Not on any school's records: an employee in Eternity HR, an Eternity team
    // member, or a verified alumnus may still sign in.
    if (pin) return fail("device_unconfirmed", "not on an institution's records");
    const other = (await hrEmployeeLogin(o.email, o.name)) ?? (await eternityLogin(o.email)) ?? (await alumniLogin(o.email, o.name));
    if (!other) {
      // One flow for new and returning people (owner, 25 Dec 2026): a product with its own sign-up (Finance, HR, Desk, Alumni,
      // Placement) opens "create your organisation" with this email filled in, instead of a "not linked" error.
      let host = "";
      try { host = new URL(back).hostname; } catch { host = ""; }
      if (/^(finance|hrms|desk|alumni|placement)(-sbx)?\./.test(host)) {
        // The provider has just proven the email: make the login and open the session now, so the person only fills in the
        // organisation's details once, with no second Google/Microsoft step (owner, 25 Dec 2026). Self-signup is off on the
        // project, so the login is made with the admin client first ("already exists" is fine).
        await admin.auth.admin.createUser({ email: o.email, email_confirm: true, user_metadata: { full_name: o.name || o.email.split("@")[0] } }).catch(() => undefined);
        const { supabase, data, error } = await signIn();
        if (error || !data.user) {
          await supabase.auth.signOut().catch(() => undefined);
          const res = NextResponse.redirect(new URL(`/signup?new=1&email=${encodeURIComponent(o.email)}`, back));
          res.cookies.delete(o.cookie);
          return res;
        }
        await logSignInAttempt(request, { ok: true, email: o.email, reason: `${o.code}_new_to_signup`, provider: o.code, origin: saved.origin });
        return done("/signup?new=1");
      }
      return fail("not_registered");
    }
    const { supabase, data, error } = await signIn();
    if (error || data.user?.id !== other) {
      await supabase.auth.signOut();
      return fail("failed", `othersignin ${error?.status ?? ""} ${(error?.message ?? "").slice(0, 80)}`);
    }
    return done(safeNext(saved.next));
  }

  // Nobody else may keep this account or email, so Supabase links the sign-in
  // to exactly this record's login.
  await admin.rpc("release_login_email" as never, { p_email: o.email, p_keep: resolved.userId } as never);
  const { supabase, data, error } = await signIn();
  if (error || data.user?.id !== resolved.userId) {
    await supabase.auth.signOut();
    return fail("failed", `signin ${error?.status ?? ""} ${(error?.message ?? "").slice(0, 80)}`);
  }
  if (pin) {
    // the provider's verified email is the login's own: this browser is remembered for PIN sign-in on that login
    if (pin.u !== resolved.userId) { await supabase.auth.signOut(); return fail("device_unconfirmed", "another login"); }
    if (!(await trustPinDevice(pin.u, pin.k, o.code, request.headers.get("user-agent")))) console.error(`[${o.code}-cb] device not remembered`);
  }
  await logSignInAttempt(request, { ok: true, email: o.email, userId: resolved.userId, provider: o.code, origin: saved.origin, reason: pin ? "device_confirmed" : null });
  if (o.after) {
    try { await o.after({ userId: resolved.userId, kind: resolved.primary.kind, schoolId: resolved.primary.schoolId }); }
    catch (e) { console.error(`[${o.code}-cb] after sign-in`, String(e).slice(0, 160)); }
  }
  return done(safeNext(saved.next));
}

/** Who may sign in with this email, decided exactly as Google / Microsoft do, but with no session opened: the platform
 *  owner or a support officer ("console"), a person on an institution's records (their one login), or an HR / Eternity /
 *  alumni login. Null = nobody (no record, or the record is gone). Used by "Sign in with fingerprint". */
export async function entitledLogin(email: string, hostSlug: string | null, name?: string): Promise<{ userId: string | null; console: boolean; school: boolean } | null> {
  if ((await isOwnerEmail(email)) || (await isConsoleEmail(email))) return { userId: null, console: true, school: false };
  const resolved = await resolveLogin(createAdminClient(), email, hostSlug, name);
  if (resolved) return { userId: resolved.userId, console: false, school: true };
  const other = (await hrEmployeeLogin(email, name)) ?? (await eternityLogin(email)) ?? (await alumniLogin(email, name));
  return other ? { userId: other, console: false, school: false } : null;
}

// Eternity HR: the login for an employee whose email is on an HR employee record
// in an organisation that has HR. Reuses the login the record is already linked
// to; otherwise links an existing login with that email, or creates one. Linking
// a login to the employee also makes it a member of the organisation with HR
// access (done by the database). Returns the login id, or null.
async function hrEmployeeLogin(email: string, name?: string): Promise<string | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  const { createClient: createJs } = await import("@supabase/supabase-js");
  const opts = { auth: { autoRefreshToken: false, persistSession: false } };
  const hr = createJs(url, key, { ...opts, db: { schema: "hr" } });
  const core = createJs(url, key, { ...opts, db: { schema: "core" } });

  const { data: emps, error } = await hr.from("employee").select("id, org_id, user_id").eq("email", email).neq("status", "left");
  if (error || !emps?.length) return null;
  const { data: subs } = await core.from("subscription").select("org_id")
    .in("org_id", [...new Set(emps.map((e) => e.org_id as string))])
    .eq("product_code", "hr").in("status", ["trial", "active", "past_due"]);
  const live = new Set((subs ?? []).map((s) => s.org_id as string));
  const mine = emps.filter((e) => live.has(e.org_id as string));
  if (!mine.length) return null;

  const linked = mine.find((e) => e.user_id)?.user_id as string | undefined;
  if (linked) return linked;

  // Rewriting the email makes the database link an existing login with it.
  const ids = mine.map((e) => e.id as number);
  await hr.from("employee").update({ email }).in("id", ids);
  const { data: again } = await hr.from("employee").select("user_id").in("id", ids).not("user_id", "is", null).limit(1);
  if (again?.[0]?.user_id) return again[0].user_id as string;

  const admin = createAdminClient();
  const { data: created, error: createErr } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name ?? email } });
  if (createErr || !created.user) return null;
  const { error: linkErr } = await hr.from("employee").update({ user_id: created.user.id }).in("id", ids);
  if (linkErr) {
    await admin.auth.admin.deleteUser(created.user.id);
    return null;
  }
  return created.user.id;
}

// Anyone whose login has been given access to an Eternity product (organisation
// member, Finance or HR team). Decided by the database; returns the login id.
async function eternityLogin(email: string): Promise<string | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  const { createClient: createJs } = await import("@supabase/supabase-js");
  const core = createJs(url, key, { auth: { autoRefreshToken: false, persistSession: false }, db: { schema: "core" } });
  const { data, error } = await core.rpc("login_for_email", { p_email: email });
  return error || !data ? null : (data as string);
}

// Eternity Alumni: a verified alumnus (imported or approved by the alumni
// office) whose record holds this email, in an institution that has Alumni.
// Reuses the linked login, or creates one the first time and links it.
async function alumniLogin(email: string, name?: string): Promise<string | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  const { createClient: createJs } = await import("@supabase/supabase-js");
  const opts = { auth: { autoRefreshToken: false, persistSession: false } };
  const alum = createJs(url, key, { ...opts, db: { schema: "alum" } });
  const { data: recs } = await alum.from("member").select("id, org_id, user_id").eq("email", email).eq("status", "verified");
  if (!recs?.length) return null;
  const live: typeof recs = [];
  for (const r of recs) {
    const { data: ok } = await alum.rpc("subscribed", { p_org: r.org_id });
    if (ok) live.push(r);
  }
  if (!live.length) return null;
  const linked = live.find((r) => r.user_id)?.user_id as string | undefined;
  if (linked) return linked;
  const admin = createAdminClient();
  const { data: created, error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name ?? email } });
  if (error || !created.user) return null;
  const { error: linkErr } = await alum.from("member").update({ user_id: created.user.id }).in("id", live.map((r) => r.id as number));
  if (linkErr) {
    await admin.auth.admin.deleteUser(created.user.id);
    return null;
  }
  return created.user.id;
}

/** Sign-in options of the institution at this host (which buttons). */
export async function signInOptions(host: string | null): Promise<{ methods: string[] } | null> {
  const slug = slugFromHost(host);
  if (!slug || slug === "console") return null;
  const { data } = await createAdminClient().rpc("sign_in_options" as never, { p_slug: slug } as never);
  const r = ((data ?? []) as unknown as { methods: string[] }[])[0];
  return r ? { methods: r.methods ?? [] } : null;
}
