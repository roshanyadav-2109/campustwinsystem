"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Linked products (0563). The database checks the person (head or ERP coordinator of this campus) and records every change.
type Result = { ok: true; message: string } | { ok: false; error: string };

export async function setLink(key: string, on: boolean): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_set" as never, { p_product: "campustwin", p_org: null, p_key: key, p_enabled: on } as never);
  if (error) return { ok: false, error: "That did not work. Please try again." };
  if (data) return { ok: false, error: String(data) };
  revalidatePath("/dashboard/settings/linked");
  return { ok: true, message: on ? "Link switched on" : "Link switched off" };
}

export async function attachAccount(account: string): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_attach" as never, { p_product: "campustwin", p_org: null, p_account: account } as never);
  if (error) return { ok: false, error: "That did not work. Please try again." };
  if (data) return { ok: false, error: String(data) };
  revalidatePath("/dashboard/settings/linked");
  return { ok: true, message: "Joined. This institution is now part of that account." };
}
