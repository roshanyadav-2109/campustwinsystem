// The second step of sign-in, decided on the server (proxy, pages, actions, routes). Safe to import from the proxy.
//
// Operations has no fingerprint or passkey (office and position logins, often shared). A session may open Operations when any of these holds:
//   1. aal2: it passed a Supabase authenticator-app check (6-digit code);
//   2. it was opened by Google or Microsoft (amr method oauth / id_token / sso): the provider's own 2-step applies;
//   3. it is a demo login (app_metadata.demo = true, written only by the server).
// Anything else, above all a plain password session, is NOT strong. The database applies a looser version of this in
// app.second_step_pending() (0291: it also accepts a passkey mark); Operations' own check here is the strict one.

const OAUTH_METHODS = ["oauth", "id_token", "sso/saml", "saml"];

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
    oauth: methods.length > 0 && !methods.includes("password") && methods.some((m) => OAUTH_METHODS.includes(m)),
    demo: ((c.app_metadata ?? {}) as Record<string, unknown>).demo === true,
  };
}

/** True when this session may open Operations. A passkey proof (from CampusTwin, same login) is deliberately not accepted here. */
export function secondStepDone(claims: Claims): boolean {
  const i = claimInfo(claims);
  return !!i.userId && (i.aal2 || i.oauth || i.demo);
}
