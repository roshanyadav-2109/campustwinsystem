// The second-step rule, in one place (the database applies the same rule in app.second_step_pending(), 0291):
//   * a session that signed in with email + password must pass a second step: an authenticator code (Supabase aal2)
//     or a passkey (a core.second_step_done row for the session);
//   * Google / Microsoft sessions (amr "oauth") rely on the provider's own 2-step and are not asked;
//   * demo logins (app_metadata.demo = true, written only by the server) are not asked.
export type Claims = { aal?: string; amr?: { method?: string }[] | unknown; session_id?: string; app_metadata?: { demo?: boolean } | null } | null | undefined;

/** True when the token alone says a second step may still be owed (a passkey mark must then be looked up). */
export function maybePending(c: Claims): boolean {
  if (!c) return false;
  if (c.aal === "aal2") return false;
  if (c.app_metadata?.demo === true) return false;
  if (!Array.isArray(c.amr)) return false;
  return c.amr.some((a) => a && typeof a === "object" && (a as { method?: string }).method === "password");
}

/** The session was opened with a password (as opposed to Google / Microsoft). */
export function usesPassword(c: Claims): boolean {
  return !!c && Array.isArray(c.amr) && c.amr.some((a) => a && typeof a === "object" && (a as { method?: string }).method === "password");
}

/** Reads the passkey mark with a plain REST call (works in the proxy as well as in server code). */
export async function passkeyDone(sessionId: string | undefined): Promise<boolean> {
  if (!sessionId || !/^[0-9a-f-]{36}$/.test(sessionId)) return false;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return false;
  try {
    const r = await fetch(`${url}/rest/v1/second_step_done?session_id=eq.${sessionId}&select=session_id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Accept-Profile": "core" }, cache: "no-store",
    });
    if (!r.ok) return false; // cannot tell: treated as "not done" (refuse)
    return ((await r.json()) as unknown[]).length > 0;
  } catch { return false; }
}

export async function isPending(c: Claims): Promise<boolean> {
  return maybePending(c) && !(await passkeyDone(c?.session_id));
}

/** Only paths on this site, never another website or the sign-in pages themselves. */
export function safeNext(next: string | null | undefined): string {
  const n = next ?? "";
  if (!n.startsWith("/") || n.startsWith("//") || n.startsWith("/\\")) return "/home";
  if (/^\/(login|verify-2step|setup-2step|set-password)/.test(n)) return "/home";
  try {
    const u = new URL(n, "https://x.invalid");
    return u.origin === "https://x.invalid" ? u.pathname + u.search : "/home";
  } catch { return "/home"; }
}
