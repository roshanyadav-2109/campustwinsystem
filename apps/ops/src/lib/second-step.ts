// The second step of sign-in, decided on the server (proxy, pages, actions, routes). Safe to import from the proxy.
//
// Operations has no fingerprint or passkey (office and position logins, often shared). A session may open Operations when any of these holds:
//   1. aal2: it passed a Supabase authenticator-app check (6-digit code);
//   2. it was opened by Google or Microsoft (amr method oauth / id_token / sso): the provider's own 2-step applies;
// Anything else, above all a plain password session, is NOT strong. The database applies a looser version of this in
// app.second_step_pending() (0291: it also accepts a passkey mark); Operations' own check here is the strict one.

// The demo environment's one-click sign-in (CampusTwin /sandbox; it works only against the demo database) opens a one-time-token
// session ("otp"): accepted only in the demo build, whose flag a live build never has.
const OAUTH_METHODS = ["oauth", "id_token", "sso/saml", "saml", ...(process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? ["otp"] : [])];

type Claims = Record<string, unknown> | null | undefined;
type Amr = { method?: string }[];

export function claimInfo(claims: Claims) {
  const c = (claims ?? {}) as Record<string, unknown>;
  const amr = Array.isArray(c.amr) ? (c.amr as Amr) : [];
  const methods = amr.map((a) => String(a?.method ?? ""));
  return {
    userId: typeof c.sub === "string" ? c.sub : "",
    sessionId: typeof c.session_id === "string" ? c.session_id : "",
    aal2: c.aal === "aal2",
    /** A registered-tablet login (0986): a hidden identity with no password method. The database ties the session to one tablet and person. */
    device: ((c.app_metadata ?? {}) as Record<string, unknown>).device_identity === true && !methods.includes("password"),
    oauth: methods.length > 0 && !methods.includes("password") && methods.some((m) => OAUTH_METHODS.includes(m)),
  };
}

/** True when this session may open Operations. A passkey proof (from CampusTwin, same login) is deliberately not accepted here. */
export function secondStepDone(claims: Claims): boolean {
  const i = claimInfo(claims);
  // a tablet session proved its two factors at sign-in (the registered tablet's key + the person's PIN, see /device); it opens only the
  // tablet screens (proxy.ts, lib/context.ts) and the database refuses anything outside the tablet's scope (0986)
  return !!i.userId && (i.aal2 || i.oauth || i.device);
}
