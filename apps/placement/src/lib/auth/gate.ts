// The second-step rule, in one place (the database applies the same rule in app.second_step_pending(), 0291):
//   * a session that signed in with email + password must pass a second step: an authenticator code (Supabase aal2),
//     or a backup code (which resets the authenticator so a new one is set up);
//   * Google / Microsoft sessions (amr "oauth") rely on the provider's own 2-step and are not asked;
//   * demo logins (app_metadata.demo = true, written only by the server) are not asked.
export type Claims = { aal?: string; amr?: { method?: string }[] | unknown; session_id?: string; app_metadata?: { demo?: boolean } | null } | null | undefined;

/** True when the token alone says a second step is still owed (the session is not yet aal2). */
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

export async function isPending(c: Claims): Promise<boolean> {
  return maybePending(c);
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
