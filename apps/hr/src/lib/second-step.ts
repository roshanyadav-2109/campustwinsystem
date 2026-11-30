// The second step of sign-in, decided on the server (proxy, pages, actions, routes). Safe to import from the proxy:
// it uses only Web Crypto.
//
// A session is "strong" (may open HR) when any of these holds:
//   1. aal2: it passed a Supabase authenticator-app (TOTP) check;
//   2. it was opened by Google or Microsoft (amr method oauth / id_token / sso): the provider's own 2-step applies;
//   3. it is a demo login (app_metadata.demo = true, written only by the server);
//   4. it passed a passkey check: the proof cookie below is valid for exactly this session and person (and the same
//      fact is recorded for the database in core.second_step_done, which row security reads).
// Anything else, above all a plain password session, is NOT strong. Unknown or missing claims count as not strong.
// The same rule, and the same four cases, are applied in the database by app.second_step_pending() (0291).

export const PROOF_COOKIE = "et_2s";
const PROOF_DAYS = 14;
const OAUTH_METHODS = ["oauth", "id_token", "sso/saml", "saml"];

type Claims = Record<string, unknown> | null | undefined;
type Amr = { method?: string }[];

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function sign(data: string): Promise<string | null> {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  const key = await crypto.subtle.importKey("raw", enc.encode("eternity-second-step:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** The cookie value that says "this session passed a passkey check". */
export async function makeProof(sessionId: string, userId: string): Promise<string | null> {
  const exp = Math.floor(Date.now() / 1000) + PROOF_DAYS * 86400;
  const body = `${sessionId}.${userId}.${exp}`;
  const sig = await sign(body);
  return sig ? `${body}.${sig}` : null;
}

export async function proofValid(proof: string | undefined | null, sessionId: string, userId: string): Promise<boolean> {
  if (!proof || !sessionId || !userId) return false;
  const parts = proof.split(".");
  if (parts.length !== 4) return false;
  const [s, u, exp, sig] = parts;
  if (s !== sessionId || u !== userId || Number(exp) < Date.now() / 1000) return false;
  const want = await sign(`${s}.${u}.${exp}`);
  return !!want && same(want, sig);
}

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

/** True when this session may open HR. `proof` is the value of the PROOF_COOKIE. */
export async function secondStepDone(claims: Claims, proof: string | undefined | null): Promise<boolean> {
  const i = claimInfo(claims);
  if (!i.userId) return false;
  if (i.aal2 || i.oauth || i.demo) return true;
  return proofValid(proof, i.sessionId, i.userId);
}
