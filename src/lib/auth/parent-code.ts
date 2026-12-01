import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Parent sign-up codes (0511). The office prints a one-time code per student; the parent redeems it here. All checks
// (one use, expiry, revocation, throttle by address) are in the database, called with the service role only.

export type CodeCheck =
  | { ok: true; school_id: number; school: string; slug: string; child: string; methods: string[]; expires_at: string }
  | { ok: false; reason: "throttled" | "unknown" | "used" | "revoked" | "expired" | string };
export type Redeemed = { ok: true; school_id: number; slug: string; guardian_id: number } | { ok: false; reason: string };

/** Accepts what people type: lower case, spaces or no dashes. Null when it cannot be a code. */
export function cleanParentCode(raw: unknown): string | null {
  const s = String(raw ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  return /^[0-9A-Z]{12}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}` : null;
}

export function reasonText(reason: string): string {
  switch (reason) {
    case "throttled": return "Too many wrong codes from this connection. Try again in an hour.";
    case "used": return "This code has already been used. Ask the school office for a new one.";
    case "revoked": return "This code was cancelled by the school. Ask the office for a new one.";
    case "expired": return "This code has expired. Ask the school office for a new one.";
    case "unproven": return "Sign in with Google or Microsoft first, or choose \"Use a password\".";
    case "not_new": return "This email already has a CampusTwin login. Sign in with it first, then open the code link again.";
    case "demo": return "Demo accounts cannot use parent codes.";
    default: return "That code doesn't work. Check it, or ask the school office for a new one.";
  }
}

export async function checkParentCode(code: string, ip: string): Promise<CodeCheck> {
  const { data, error } = await createAdminClient().rpc("parent_code_check" as never, { p_code: code, p_ip: ip } as never);
  if (error || !data) return { ok: false, reason: "unknown" };
  return data as unknown as CodeCheck;
}

export async function redeemParentCode(code: string, ip: string, userId: string, how: "provider" | "password" | "signed_in",
  extra: { name?: string; relation?: string; phone?: string } = {}): Promise<Redeemed> {
  const { data, error } = await createAdminClient().rpc("parent_code_redeem" as never, {
    p_code: code, p_ip: ip, p_user: userId, p_how: how, p_name: extra.name ?? null, p_relation: extra.relation ?? null, p_phone: extra.phone ?? null,
  } as never);
  if (error || !data) return { ok: false, reason: "unknown" };
  return data as unknown as Redeemed;
}

/** Google / Microsoft sign-in carrying a code: the provider has proven this email (and prove_login_email has already run), so
 *  the login for it is found or made, and the code links it as the child's parent. The guardian record then carries the
 *  proven email, so the usual sign-in (records by email) finds it. */
export async function redeemForProvider(code: string, email: string, name: string | undefined, ip: string): Promise<Redeemed> {
  const chk = await checkParentCode(code, ip);
  if (!chk.ok) return { ok: false, reason: chk.reason };
  const admin = createAdminClient();
  const { data: found } = await admin.rpc("auth_user_for_email" as never, { p_email: email } as never);
  let userId = (found as unknown as string | null) ?? null;
  if (!userId) {
    const { data: created, error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name ?? email } });
    if (error || !created.user) return { ok: false, reason: "unknown" };
    userId = created.user.id;
  }
  return redeemParentCode(code, ip, userId, "provider", { name });
}

export function clientIp(h: Headers): string {
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}
