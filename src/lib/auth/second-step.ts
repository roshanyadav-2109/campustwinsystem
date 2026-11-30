import "server-only";
import { cookies } from "next/headers";
import { createAuthClient } from "@/lib/supabase/server";
import { SECOND_STEP_COOKIE, decodeClaims, isDemo, isPasswordSession, secondStepPending } from "@/lib/auth/two-step";
import { methodsOf } from "@/lib/auth/passkey";

export type Person = {
  id: string; email: string; sessionId: string;
  /** signed in with a password (not Google / Microsoft) */
  password: boolean; demo: boolean;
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
  return {
    id: claims.sub, email: String(claims.email ?? ""), sessionId: String(c.session_id ?? ""),
    password: isPasswordSession(c), demo: isDemo(c), done: !(await secondStepPending(token, proof)),
  };
}

/** Where a password session that still owes a second step goes: set one up, or prove it. */
export async function secondStepPage(personId: string): Promise<"/verify-2step" | "/setup-2step"> {
  const m = await methodsOf(personId);
  return m.totp + m.passkeys > 0 ? "/verify-2step" : "/setup-2step";
}
