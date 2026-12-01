"use server";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { coreClient } from "@/lib/auth/core-client";
import { currentPerson } from "@/lib/auth/second-step";
import { checkParentCode, cleanParentCode, clientIp, reasonText, redeemParentCode } from "@/lib/auth/parent-code";

// The parent's side of a parent sign-up code (0511). Every check that matters (one use, expiry, throttle by address) is in
// the database; these actions only carry the request. Nothing here links anything by email:
//   * signed in already: the code links THIS login (by id);
//   * password: a new login is made with pw_signup=true, so the 0383 rule applies (refused when the email is on any record,
//     and never email-proven); the code links it by id and its guardian record does not carry the typed email.

type Fail = { ok: false; error: string };
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function lookupCode(raw: string): Promise<{ ok: true; code: string; school: string; child: string; slug: string } | Fail> {
  const code = cleanParentCode(raw);
  if (!code) return { ok: false, error: "A code has 12 letters and numbers, like ABCD-EFGH-JKMN." };
  const r = await checkParentCode(code, clientIp(await headers()));
  if (!r.ok) return { ok: false, error: reasonText(r.reason) };
  return { ok: true, code, school: r.school, child: r.child, slug: r.slug };
}

export async function joinSignedIn(raw: string): Promise<{ ok: true } | Fail> {
  const code = cleanParentCode(raw);
  if (!code) return { ok: false, error: reasonText("unknown") };
  const p = await currentPerson();
  if (!p) return { ok: false, error: "Sign in first." };
  if (!p.done) return { ok: false, error: "Finish signing in (your second step) first." };
  if (p.demo) return { ok: false, error: reasonText("demo") };
  const r = await redeemParentCode(code, clientIp(await headers()), p.id, "signed_in");
  return r.ok ? { ok: true } : { ok: false, error: reasonText(r.reason) };
}

export async function joinWithPassword(input: { code: string; name: string; relation: string; phone: string; email: string }): Promise<{ ok: true; to: string } | Fail> {
  const code = cleanParentCode(input?.code);
  if (!code) return { ok: false, error: reasonText("unknown") };
  const name = String(input.name ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const email = String(input.email ?? "").trim().toLowerCase().slice(0, 200);
  const relation = String(input.relation ?? "").trim().slice(0, 40);
  const phone = String(input.phone ?? "").trim().slice(0, 20);
  if (!name) return { ok: false, error: "Enter your name." };
  if (!EMAIL_OK.test(email)) return { ok: false, error: "Enter your email address." };
  if (phone && !/^[+\d][\d\s-]{6,19}$/.test(phone)) return { ok: false, error: "The phone number does not look right." };
  const ip = clientIp(await headers());
  const check = await checkParentCode(code, ip);
  if (!check.ok) return { ok: false, error: reasonText(check.reason) };

  const admin = createAdminClient();
  // pw_signup: the database refuses an email that is on anyone's records and marks the login as not email-proven (0383)
  const { data: created, error } = await admin.auth.admin.createUser({
    email, email_confirm: true, user_metadata: { full_name: name }, app_metadata: { pw_signup: true, ct_parent: true },
  });
  if (error || !created.user) {
    const m = String(error?.message ?? "");
    if (/already been registered|already exists|duplicate/i.test(m)) return { ok: false, error: reasonText("not_new") };
    if (/records/i.test(m)) return { ok: false, error: "This email is already on a school's records. Sign in with Google or Microsoft using it instead." };
    return { ok: false, error: "Your login couldn't be made. Try again, or sign in with Google or Microsoft." };
  }
  const userId = created.user.id;
  const r = await redeemParentCode(code, ip, userId, "password", { name, relation, phone });
  if (!r.ok) {
    await admin.auth.admin.deleteUser(userId);
    return { ok: false, error: reasonText(r.reason) };
  }
  const { data: token, error: tErr } = await coreClient().rpc("password_set_issue", { p_user: userId, p_by: null, p_school: r.school_id });
  if (tErr || !token) return { ok: false, error: "You are linked to your child, but the password step failed. Ask the school office for a set-password link." };
  return { ok: true, to: `/set-password/${token as string}` };
}
