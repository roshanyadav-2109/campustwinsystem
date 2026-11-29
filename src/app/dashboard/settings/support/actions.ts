"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Settings → Support access (0265): let a CampusTwin support officer in for a while, or end it.
// The database decides who may (the Head; otherwise the ERP Coordinator; otherwise principal/office).
type R = { ok: true; message: string } | { ok: false; error: string };
const PATH = "/dashboard/settings/support";
const plain = (e: { code?: string; message: string } | null, f: string) => (e?.code === "P0001" ? e.message : f);

export async function grantSupport(officerId: number, hours: number, canWrite: boolean): Promise<R> {
  if (![2, 24, 168].includes(hours)) return { ok: false, error: "Choose 2 hours, 24 hours or 7 days." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("support_grant_access" as never, { p_officer: officerId, p_hours: hours, p_write: canWrite } as never);
  if (error) return { ok: false, error: plain(error, "Could not give access. Please try again.") };
  revalidatePath(PATH);
  return { ok: true, message: `CampusTwin support can now ${canWrite ? "see and change" : "see"} your institution's data for ${hours === 168 ? "7 days" : `${hours} hours`}.` };
}

export async function revokeSupport(grantId: number): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("support_revoke" as never, { p_grant: grantId } as never);
  if (error) return { ok: false, error: plain(error, "Could not end access. Please try again.") };
  revalidatePath(PATH);
  return { ok: true, message: "Support access ended." };
}
