"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// People links (0570-0576): per-link settings, "Sync now", and the staff matching screen. The database checks the person
// (head / ERP coordinator; the office too for staff matching) and records every change.
type Result = { ok: true; message: string } | { ok: false; error: string };
const FAIL = "That did not work. Please try again.";

export async function savePeopleSettings(key: string, enabled: boolean, settings: Record<string, unknown>): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_set" as never, { p_product: "campustwin", p_org: null, p_key: key, p_enabled: enabled, p_settings: settings } as never);
  if (error) return { ok: false, error: FAIL };
  if (data) return { ok: false, error: String(data) };
  revalidatePath("/dashboard/settings/linked");
  return { ok: true, message: "Saved" };
}

export async function syncPeople(key: string): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_people_sync" as never, { p_product: "campustwin", p_key: key, p_org: null } as never);
  if (error) return { ok: false, error: FAIL };
  if (data) return { ok: false, error: String(data) };
  revalidatePath("/dashboard/settings/linked");
  return { ok: true, message: "Started. Records arrive in the other product within a few minutes." };
}

export async function staffAct(action: string, args: Record<string, string | number>): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_staff_act" as never, { p_product: "campustwin", p_org: null, p_action: action, p_args: args } as never);
  if (error) return { ok: false, error: FAIL };
  revalidatePath("/dashboard/settings/linked/staff");
  const text = data ? String(data) : "";
  if (action === "match" || action === "offer_all") return { ok: true, message: text || "Done" };
  if (text) return { ok: false, error: text };
  return { ok: true, message: "Done" };
}

export async function setAlumniShare(email: boolean, phone: boolean): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_my_alumni_share" as never, { p_email: email, p_phone: phone } as never);
  if (error) return { ok: false, error: FAIL };
  if (data) return { ok: false, error: String(data) };
  revalidatePath("/dashboard/portfolio");
  return { ok: true, message: "Saved" };
}
