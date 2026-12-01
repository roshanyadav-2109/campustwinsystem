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

/** A one-time "set your password" token for a login that has no password yet. `again` re-reads the gate after the login is made
 *  (the office's code or invitation is the proof, checked again each time). */
export async function passwordToken(g: Gate, again: () => Promise<Gate>): Promise<string | null> {
  if (!g.ok || g.state === "unproven" || g.has_password) return null;
  // Only a login the gate itself made: a login that already exists elsewhere (HR, CampusTwin, Google-only) keeps its own way in.
  if (g.state === "proven" && g.user_id) {
    const { data } = await adminAuth().getUserById(g.user_id);
    if (data.user?.app_metadata?.plc_gate !== true) return null;
  }
  if (!(await prepareLogin(g))) return null;
  const now = await again();
  if (!now.ok || !now.user_id || now.state !== "proven" || now.has_password) return null;
  const { data, error } = await coreService().rpc("password_set_issue", { p_user: now.user_id, p_by: null });
  return error || !data ? null : String(data);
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
