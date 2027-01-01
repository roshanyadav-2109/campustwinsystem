"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSession } from "@/lib/session";

/** The institution's organisation record (the account's official domains hang off it). */
export async function myOrgId(): Promise<string | null> {
  const session = await getSession();
  if (!session) return null;
  const { data } = await createAdminClient().from("school").select("org_id").eq("id", session.schoolId).maybeSingle();
  return (data as { org_id: string | null } | null)?.org_id ?? null;
}

export type OfficialDomainsView = { can_edit: boolean; domains: string[] } | null;

export async function getOfficialDomains(): Promise<OfficialDomainsView> {
  const org = await myOrgId();
  if (!org) return null;
  const { data, error } = await (await createClient()).rpc("official_domains" as never, { p_org: org } as never);
  return error ? null : ((data as OfficialDomainsView) ?? null);
}

/** Replace the list (public.official_domains_set, 0988: the main admin or the IT coordinator; the database decides). */
export async function saveOfficialDomains(_: { error?: string; ok?: string } | null, f: FormData): Promise<{ error?: string; ok?: string }> {
  const org = await myOrgId();
  if (!org) return { error: "This institution isn't fully set up yet. Please contact our support." };
  const list = String(f.get("domains") ?? "").split(/[\r\n,;\s]+/).map((d) => d.trim()).filter(Boolean);
  const { data, error } = await (await createClient()).rpc("official_domains_set" as never, { p_org: org, p_domains: list } as never);
  if (error) return { error: "Couldn't save. Try again." };
  if (data) return { error: String(data) };
  revalidatePath("/dashboard/settings/official-email");
  return { ok: "Saved." };
}
