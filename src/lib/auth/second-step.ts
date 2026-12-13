import "server-only";
import { cookies } from "next/headers";
import { createAuthClient } from "@/lib/supabase/server";
import { SECOND_STEP_COOKIE, decodeClaims, isPasswordSession, secondStepPending } from "@/lib/auth/two-step";
import { methodsOf } from "@/lib/auth/passkey";
import { plainPerson } from "@/lib/auth/fingerprint-scope";
import { consoleState } from "@/lib/support";

export type Person = {
  id: string; email: string; sessionId: string;
  /** signed in with a password (not Google / Microsoft) */
  password: boolean;
  /** a member of our company console (1001): owes the second step even after Google / Microsoft */
  console: boolean;
  /** a second step is owed in this session at all (a password session, or a console member) */
  needs: boolean;
  /** the second step is passed (or not owed) */
  done: boolean;
};

/** Who is signed in (token signature checked), and where they stand on the second step. */
export async function currentPerson(): Promise<Person | null> {
  const supabase = await createAuthClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token ?? null;
  const c = decodeClaims(token);
  if (!c || c.sub !== claims.sub) return null;
  const proof = (await cookies()).get(SECOND_STEP_COOKIE)?.value;
  const password = isPasswordSession(c);
  // a console member's Google / Microsoft session: done once an authenticator code (aal2) or a passkey proved it (src/lib/support.ts)
  const cs = password ? null : await consoleState();
  const member = cs?.state === "ok" || cs?.state === "step";
  return {
    id: claims.sub, email: String(claims.email ?? ""), sessionId: String(c.session_id ?? ""),
    password, console: member, needs: password || member,
    done: password ? !(await secondStepPending(token, proof)) : cs?.state !== "step",
  };
}

/** Where a password session that still owes a second step goes: set one up, or prove it. */
/** What this person can use as a second step: a fingerprint counts only for students, parents and teachers without a
 *  position (office logins use the authenticator app). `fingerprint` says whether it may be offered at all. */
export async function usableMethods(userId: string): Promise<{ totp: number; passkeys: number; codes: number; fingerprint: boolean }> {
  const m = await methodsOf(userId);
  const fingerprint = await plainPerson(userId);
  return { ...m, passkeys: fingerprint ? m.passkeys : 0, fingerprint };
}

export async function secondStepPage(personId: string): Promise<"/verify-2step" | "/setup-2step"> {
  const m = await usableMethods(personId);
  return m.totp + m.passkeys > 0 ? "/verify-2step" : "/setup-2step";
}
