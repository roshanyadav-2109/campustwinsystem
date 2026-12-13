import "server-only";
import { cache } from "react";
import { getVerifiedClaims } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// The signed-in user's email if they are a platform owner, else null. Owners are
// an allowlist (public.platform_owner) checked with the service-role client; this
// is the single gate for the company console. Cached per request.
export const getOwnerEmail = cache(async (): Promise<string | null> => {
  const claims = await getVerifiedClaims();
  const email = (claims?.email as string | undefined)?.trim().toLowerCase();
  if (!email) return null;
  const admin = createAdminClient();
  const { data: row } = await admin.from("platform_owner").select("email").eq("email", email).maybeSingle();
  return row ? email : null;
});

// True if the given email is on the owner allowlist (used by the Google callback).
export async function isOwnerEmail(email: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data } = await admin.from("platform_owner").select("email").eq("email", email.trim().toLowerCase()).maybeSingle();
  return !!data;
}

// True if the email belongs to an active CampusTwin support officer (0265): they
// sign in to the console like an owner, but see only what institutions allow.
export async function isSupportOfficerEmail(email: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data } = await admin.from("support_officer" as never).select("id").eq("email", email.trim().toLowerCase()).eq("active", true).maybeSingle();
  return !!data;
}

// True if the email may sign in to the company console (1001): an active member of our team, or someone whose invite is
// still open (they sign in with that email, then accept it).
export async function isConsoleEmail(email: string): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (createAdminClient() as any).schema("core").rpc("console_email_kind", { p_email: email.trim().toLowerCase() });
  return data === "member" || data === "invite";
}
