import { cookieDomainForHost } from "@/lib/supabase/cookie-domain";

// The phone app's own address (app.campustwin.org): everyone signs in here, whatever their institution; nobody types a link
// (owner, 2 Jan 2027). After sign-in /open finds the person's institution and opens it. "app" is a reserved name
// (core.reserved_name), so no institution can have it, and the database falls back to the person's own institution here.
// (No server-only import: the proxy uses it too.)
export const APP_SLUG = "app";
/** "This phone signs in at the app's address": logging out goes back there, not to one institution's page. Opens nothing. */
export const APP_COOKIE = "ct_app";

const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
const SUFFIX = process.env.NEXT_PUBLIC_HOST_SUFFIX || "";

/** https://<slug>.campustwin.org (the demo's addresses carry its suffix). */
export const siteOf = (slug: string) => `https://${slug}${SUFFIX}.${BASE}`;
export const APP_LOGIN = `${siteOf(APP_SLUG)}/login`;

export const appCookieOptions = (host: string | null) => ({
  path: "/", sameSite: "lax" as const, secure: true, httpOnly: true, maxAge: 400 * 86400, domain: cookieDomainForHost(host),
});

export type Mine = { school_id: number; name: string; slug: string; role: string };
/** One entry per institution: a teacher who is also a parent there has one (the menu switches the view). */
export const oncePerInstitution = (rows: Mine[]) => rows.filter((r, n) => rows.findIndex((x) => x.slug === r.slug) === n);
