"use server";
import { createClient } from "@/lib/supabase";
import { claimInfo } from "@/lib/second-step";

// Eternity Operations has no fingerprint or passkey: a password login's second step is the 6-digit code from an authenticator
// app (checked by Supabase in the browser, which gives the session aal2), or, after a lost phone, a backup code.
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function who() {
  const db = await createClient();
  const { data } = await db.auth.getClaims();
  const i = claimInfo(data?.claims as Record<string, unknown> | undefined);
  return i.userId ? { db, ...i } : null;
}

/** 10 one-time codes, shown once. The database allows it only for a session that has passed its second step. */
export async function issueBackupCodes(): Promise<Result<{ codes: string[] }>> {
  const w = await who();
  if (!w) return { ok: false, error: "Please sign in again." };
  const { data, error } = await w.db.schema("public" as never).rpc("mfa_backup_issue" as never);
  if (error || !Array.isArray(data)) return { ok: false, error: "The backup codes could not be made. Finish your second step first." };
  return { ok: true, codes: data as string[] };
}

/** Lost phone: a good backup code removes the person's second step, so they set up a new one straight away. */
export async function useBackupCode(code: string): Promise<Result> {
  const w = await who();
  if (!w) return { ok: false, error: "Please sign in again." };
  const { data, error } = await w.db.schema("public" as never).rpc("mfa_backup_use" as never, { p_code: code.slice(0, 40) } as never);
  if (error) return { ok: false, error: /too many/i.test(error.message) ? "Too many tries. Please wait a while and try again." : "That code did not work." };
  if (data !== true) return { ok: false, error: "That code did not work." };
  return { ok: true };
}
