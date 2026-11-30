"use server";
import { headers } from "next/headers";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeNext } from "@/lib/safe-next";
import { slugFromHost } from "@/lib/host-slug";
import { logSignInAttempt } from "@/lib/access-log";
import { clearTries, failedTry, lockedFor, waitText } from "@/lib/auth/core-client";
import { markDone, methodsOf, registrationOptions, signInOptions, verifyRegistration, verifySignIn } from "@/lib/auth/passkey";
import { currentPerson } from "@/lib/auth/second-step";
import { OFFICE_LOGIN_TEXT, plainPerson } from "@/lib/auth/fingerprint-scope";
import { decodeClaims } from "@/lib/auth/two-step";
import { entitledLogin } from "@/app/auth/complete-sign-in";

// "Sign in with fingerprint": a usernameless WebAuthn sign-in (the browser offers the person's own fingerprint or face
// credential). Hosted Supabase has no WebAuthn sign-in, so once our server has checked the assertion against
// core.passkey, it opens a real Supabase session itself: auth.admin.generateLink (type magiclink; it only RETURNS a
// one-time token, nothing is emailed) and verifyOtp with that token, in the same request, so the token never reaches
// the browser. The session is an "otp" session (not a password one), so it owes no second step; the fingerprint
// already was one, and is recorded in core.second_step_done (method "fingerprint") like the other second steps.

type Fail = { ok: false; error: string };
const fail = (error: string): Fail => ({ ok: false, error });
const IP_FREE = 30; // a school shares one address: only a long run of refused tries from it locks it

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

export async function fingerprintSignInOptions() {
  const wait = await lockedFor(`fpip:${await clientIp()}`);
  if (wait > 0) return fail(`Too many tries. Try again in ${waitText(wait)}.`);
  try { return { ok: true as const, options: await signInOptions() }; }
  catch (e) { return fail(e instanceof Error ? e.message : "Fingerprint isn't available here."); }
}

export async function fingerprintSignInVerify(response: AuthenticationResponseJSON, next?: string | null): Promise<{ ok: true; to: string } | Fail> {
  const h = await headers();
  const req = { headers: h };
  const ipKey = `fpip:${await clientIp()}`;
  const wait = await lockedFor(ipKey);
  if (wait > 0) return fail(`Too many tries. Try again in ${waitText(wait)}.`);
  const refused = async (reason: string, message: string, email?: string, userId?: string) => {
    await logSignInAttempt(req, { ok: false, email, userId, provider: "fingerprint", reason: `fingerprint_${reason}` });
    return fail(message);
  };

  const v = await verifySignIn(response);
  if (!v.ok) {
    await failedTry(ipKey, IP_FREE);
    return v.why === "unknown"
      ? refused("unknown", "This fingerprint isn't set up for CampusTwin any more. Sign in another way, then add it again from your profile menu.")
      : refused("bad", "That fingerprint didn't work. Try again, or use another way.");
  }
  const userKey = `fp:${v.userId}`;
  const userWait = await lockedFor(userKey);
  if (userWait > 0) return fail(`Too many tries. Try again in ${waitText(userWait)}.`);

  // who the credential belongs to, and whether they may still open anything (the same decision as Google / Microsoft)
  const admin = createAdminClient();
  const { data: got } = await admin.auth.admin.getUserById(v.userId);
  const email = (got.user?.email ?? "").toLowerCase();
  const bannedUntil = (got.user as { banned_until?: string | null } | null)?.banned_until;
  if (!got.user || !email || (bannedUntil && new Date(bannedUntil) > new Date())) return refused("no_account", "This account can't sign in. Ask your office.", email || undefined, v.userId);
  const name = String((got.user.user_metadata as { full_name?: string } | null)?.full_name ?? "") || undefined;
  const here = slugFromHost(h.get("host"));
  const who = await entitledLogin(email, here, name);
  if (!who || (!who.console && !who.school) || (who.userId && who.userId !== v.userId)) {
    await failedTry(userKey);
    return refused("not_registered", "This account isn't registered here. Ask your office to add your email.", email, v.userId);
  }

  // a fingerprint is for students, parents and teachers without a position only
  // (only a person on an institution's records right now: an HR, Eternity or alumni login, or a record that has ended, is refused)
  if (who.console || !who.school || !(await plainPerson(v.userId))) return refused("office", OFFICE_LOGIN_TEXT, email, v.userId);

  // the session: a one-time token made and used right here
  if (who.userId) await admin.rpc("release_login_email" as never, { p_email: email, p_keep: v.userId } as never);
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkErr || !tokenHash) { console.error("[fingerprint] link", linkErr?.status, String(linkErr?.message ?? "").slice(0, 80)); return refused("failed", "Sign-in didn't go through. Try again.", email, v.userId); }
  const supabase = await createAuthClient();
  const { data: s, error: otpErr } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (otpErr || s.user?.id !== v.userId || !s.session) {
    await supabase.auth.signOut();
    console.error("[fingerprint] session", otpErr?.status, String(otpErr?.message ?? "").slice(0, 80));
    return refused("failed", "Sign-in didn't go through. Try again.", email, v.userId);
  }
  const sessionId = decodeClaims(s.session.access_token)?.session_id;
  if (!sessionId || !(await markDone({ id: v.userId, sessionId }, "fingerprint"))) {
    await supabase.auth.signOut();
    return refused("failed", "Sign-in didn't go through. Try again.", email, v.userId);
  }
  await clearTries(userKey);
  await logSignInAttempt(req, { ok: true, email, userId: v.userId, provider: "fingerprint" });

  const nx = safeNext(next);
  // the owner and support officers open the company console unless they came for a particular page
  const toConsole = who.console && nx === "/dashboard" && (!here || here === "console");
  return { ok: true, to: toConsole ? "/console" : nx };
}

// ---------------------------------------------------------------- adding a fingerprint (from the profile menu)
// Any signed-in person (Google, Microsoft, or a password session that has passed its second step); not shared demo logins.
async function adder() {
  const p = await currentPerson();
  return p && p.done && !p.demo ? p : null;
}
const OFFICE = OFFICE_LOGIN_TEXT;
const NO = "Sign in again to continue.";

export async function fingerprintAddOptions() {
  const p = await adder();
  if (!p) return fail(NO);
  if (!(await plainPerson(p.id))) return fail(OFFICE);
  try { return { ok: true as const, options: await registrationOptions({ id: p.id, email: p.email }) }; }
  catch (e) { return fail(e instanceof Error ? e.message : "Fingerprint isn't available here."); }
}
export async function fingerprintAddVerify(response: RegistrationResponseJSON, name: string): Promise<{ ok: true; count: number } | Fail> {
  const p = await adder();
  if (!p) return fail(NO);
  if (!(await plainPerson(p.id))) return fail(OFFICE);
  if (!(await verifyRegistration(p, response, name))) return fail("The fingerprint couldn't be saved. Try again.");
  await logSignInAttempt({ headers: await headers() }, { ok: true, email: p.email, userId: p.id, provider: p.password ? "password" : "fingerprint", reason: "fingerprint_set_up" });
  return { ok: true, count: (await methodsOf(p.id)).passkeys };
}
