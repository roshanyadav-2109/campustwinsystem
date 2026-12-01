import "server-only";
import { adminAuth, coreService } from "@/lib/auth/service";
import { cookies } from "next/headers";
import { serviceClient } from "@/lib/service";

// The sign-in gate for students and invited recruiters (0400b). A student proves roll number + office code (plc.claim_gate); a
// recruiter holds an invitation token (plc.invite_gate). Neither links anything: the student record is linked by package B's
// plc.claim_my_record and the recruiter by package E's plc.recruiter_invite_accept, after a proven sign-in. The gate only makes
// sure a login exists for the email (no password) and is a no-rights member of the institution, so the shared Google /
// Microsoft sign-in admits it, or hands out a one-time set-password link when the login has no password at all.
export type Gate = { ok: boolean; org_id?: string; email?: string; user_id?: string | null; state?: "none" | "proven" | "unproven"; has_password?: boolean };

export async function claimGate(email: string, roll: string, code: string): Promise<Gate> {
  const { data, error } = await serviceClient("plc").rpc("claim_gate", { p_email: email, p_roll: roll, p_code: code });
  return error || !data ? { ok: false } : (data as Gate);
}
export async function inviteGate(token: string): Promise<Gate> {
  const { data, error } = await serviceClient("plc").rpc("invite_gate", { p_token: token });
  return error || !data ? { ok: false } : (data as Gate);
}

/** Make the login when there is none (no password; Google / Microsoft prove the email), then the membership.
 *  An unproven password sign-up gets nothing: only Google / Microsoft (which proves the email) opens it. */
export async function prepareLogin(g: Gate): Promise<boolean> {
  if (!g.ok || !g.org_id || !g.email) return false;
  if (g.state === "unproven") return true;
  if (g.state === "none") {
    const made = await adminAuth().createUser({ email: g.email, email_confirm: true, app_metadata: { plc_gate: true } });
    if (made.error && !/already|registered|exists/i.test(made.error.message)) return false;
  }
  const { data } = await serviceClient("plc").rpc("gate_member", { p_org: g.org_id, p_email: g.email });
  return data === true;
}

/** A one-time "set your password" token for a login that has no password yet (review 1, C1). The login is made by the gate when
 *  missing, then plc.pw_link_prepare marks it NOT email-proven and binds it to this institution only (no email-based link
 *  anywhere else resolves to it until a Google / Microsoft sign-in proves the email). `again` re-reads the gate after the login
 *  is made (the office's code or invitation is the proof, checked again each time). */
export async function passwordToken(g: Gate, again: () => Promise<Gate>, kind: "claim" | "invite"): Promise<string | null> {
  if (!g.ok || !g.org_id || !g.email || g.has_password) return null;
  if (g.state === "none") {
    const made = await adminAuth().createUser({ email: g.email, email_confirm: true, app_metadata: { plc_gate: true } });
    if (made.error && !/already|registered|exists/i.test(made.error.message)) return null;
  }
  const now = await again();
  if (!now.ok || now.org_id !== g.org_id || !now.user_id || now.has_password) return null;
  const { data, error } = await serviceClient("plc").rpc("pw_link_prepare", { p_org: g.org_id, p_email: g.email, p_kind: kind });
  const user = (data as { user_id?: string } | null)?.user_id;
  if (error || !user) return null;
  const { data: token, error: e2 } = await coreService().rpc("password_set_issue", { p_user: user, p_by: null });
  return e2 || !token ? null : String(token);
}

export const emailHint = (e: string) => {
  const [l, d] = e.split("@");
  return `${l.slice(0, 2)}***@${d ?? ""}`;
};

// What the student typed, kept for 30 minutes in their own browser (httpOnly) across the provider sign-in and the password set-up.
export const CLAIM_COOKIE = "plc_claim";
export type HeldClaim = { email: string; roll: string; code: string };
export async function heldClaim(): Promise<HeldClaim | null> {
  try {
    const v = JSON.parse((await cookies()).get(CLAIM_COOKIE)?.value ?? "") as HeldClaim;
    return v && typeof v.email === "string" && typeof v.roll === "string" && typeof v.code === "string" ? v : null;
  } catch { return null; }
}
export async function holdClaim(v: HeldClaim) {
  (await cookies()).set(CLAIM_COOKIE, JSON.stringify(v), { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 30 * 60 });
}

// The invitation a recruiter is part-way through (set-password path), so the first sign-in comes back to it.
export const JOIN_COOKIE = "plc_join";
export async function heldJoin(): Promise<string | null> {
  const v = (await cookies()).get(JOIN_COOKIE)?.value ?? "";
  return /^rinv_[0-9a-f]{48}$/.test(v) ? v : null;
}
export async function holdJoin(token: string) {
  (await cookies()).set(JOIN_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 });
}
