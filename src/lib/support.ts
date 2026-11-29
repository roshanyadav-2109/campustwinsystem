import "server-only";
import { cache } from "react";
import { getVerifiedClaims } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Who is using the company console (0265): a platform owner (full access), or a
// CampusTwin support officer (only institutions assigned to them, and only
// while that institution has granted access). Cached per request.
export type ConsoleUser =
  | { kind: "owner"; email: string; name: string | null }
  | { kind: "support"; email: string; name: string; officerId: number };

export const getConsoleUser = cache(async (): Promise<ConsoleUser | null> => {
  const claims = await getVerifiedClaims();
  const email = (claims?.email as string | undefined)?.trim().toLowerCase();
  if (!email) return null;
  const admin = createAdminClient();
  const [{ data: owner }, { data: officer }] = await Promise.all([
    admin.from("platform_owner").select("email").eq("email", email).maybeSingle(),
    admin.from("support_officer" as never).select("id, full_name").eq("email", email).eq("active", true).maybeSingle(),
  ]);
  if (owner) return { kind: "owner", email, name: null };
  const o = officer as { id: number; full_name: string } | null;
  return o ? { kind: "support", email, name: o.full_name, officerId: Number(o.id) } : null;
});

export type SupportGrant = { grantId: number; canWrite: boolean; expiresAt: string; officerName: string };

/** The support officer's live grant at a school, or null. Owners don't need one. */
export const getSupportGrant = cache(async (email: string, schoolId: number): Promise<SupportGrant | null> => {
  const admin = createAdminClient();
  const { data } = await admin.rpc("support_access_for" as never, { p_email: email, p_school: schoolId } as never);
  const r = ((data ?? []) as { grant_id: number; can_write: boolean; expires_at: string; officer_name: string }[])[0];
  return r ? { grantId: Number(r.grant_id), canWrite: !!r.can_write, expiresAt: r.expires_at, officerName: r.officer_name } : null;
});

/** Write one support action into the institution's access log (best effort). */
export async function logSupport(email: string, schoolId: number, kind: "view" | "change" | "export", label: string, detail?: Record<string, unknown>) {
  try {
    await createAdminClient().rpc("support_log_activity" as never, { p_email: email, p_school: schoolId, p_kind: kind, p_label: label, p_detail: detail ?? null } as never);
  } catch { /* logging never blocks the console */ }
}

/** May the signed-in console user read this school? Owners always; officers with a live grant. */
export async function consoleCanRead(schoolId: number): Promise<ConsoleUser | null> {
  const u = await getConsoleUser();
  if (!u) return null;
  if (u.kind === "owner") return u;
  return (await getSupportGrant(u.email, schoolId)) ? u : null;
}

/** May the signed-in console user change this school? Owners always; officers whose grant allows changes. */
export async function consoleCanWrite(schoolId: number): Promise<ConsoleUser | null> {
  const u = await getConsoleUser();
  if (!u) return null;
  if (u.kind === "owner") return u;
  const g = await getSupportGrant(u.email, schoolId);
  return g?.canWrite ? u : null;
}
