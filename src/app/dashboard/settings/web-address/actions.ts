"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { forgetAddress, refreshAddress } from "@/lib/web-address";

// Settings > Web address (0901): the institution's own address for CampusTwin. The database decides who may change it
// (the account's main admin only) and logs every change; the server then does the Cloudflare part.
export type WebAddressView = {
  product: "campustwin" | "placement";
  allowed: boolean;
  me_main: boolean;
  ours: string;
  main_admin: string | null;
  host: null | {
    id: number; hostname: string; status: "waiting" | "checking" | "live" | "failed"; use_own: boolean; send_ours: boolean;
    in_use: boolean; error: string | null; registered: boolean; checked_at: string | null; verified_at: string | null;
  };
};
type Result = { ok: true; text?: string } | { ok: false; error: string };
const PATH = "/dashboard/settings/web-address";
const FAILED = "Could not save. Try again.";

async function read(): Promise<WebAddressView | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("web_address_get" as never, { p_product: "campustwin", p_org: null } as never);
  return (data as WebAddressView | null) ?? null;
}

/** The address and where it stands. For the main admin, an address that is not live yet is checked again first. */
export async function getWebAddress(): Promise<WebAddressView | null> {
  const v = await read();
  if (v?.me_main && v.host && v.host.status !== "live") {
    await refreshAddress(v.host.id);
    return read();
  }
  return v;
}

export async function saveWebAddress(hostname: string): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("web_address_set" as never, { p_product: "campustwin", p_org: null, p_hostname: hostname } as never);
  const r = data as { ok?: boolean; error?: string; id?: number; old?: { cf_id: string | null; route_id: string | null } | null } | null;
  if (error || !r) return { ok: false, error: FAILED };
  if (r.error) return { ok: false, error: r.error };
  await forgetAddress(r.old);
  if (r.id) await refreshAddress(r.id);
  revalidatePath(PATH);
  return { ok: true, text: "Saved. Now add the DNS record below." };
}

export async function removeWebAddress(): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("web_address_remove" as never, { p_product: "campustwin", p_org: null } as never);
  const r = data as { ok?: boolean; error?: string; old?: { cf_id: string | null; route_id: string | null; hostname: string } } | null;
  if (error || !r) return { ok: false, error: FAILED };
  if (r.error) return { ok: false, error: r.error };
  await forgetAddress(r.old);
  revalidatePath(PATH);
  return { ok: true, text: "Removed. People use our address." };
}

export async function chooseWebAddress(useOwn: boolean, sendOurs: boolean): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("web_address_choose" as never, { p_product: "campustwin", p_org: null, p_use_own: useOwn, p_send_ours: sendOurs } as never);
  const r = data as { ok?: boolean; error?: string; in_use?: boolean } | null;
  if (error || !r) return { ok: false, error: FAILED };
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(PATH);
  return { ok: true, text: !useOwn ? "Saved. People use our address." : r.in_use ? "Saved. Your address is now the main one." : "Saved. It starts once your address is live." };
}

export async function checkWebAddress(): Promise<Result> {
  const v = await read();
  if (!v?.host) return { ok: false, error: "Add your address first." };
  if (!v.me_main) return { ok: false, error: "Only the main admin can check the address." };
  await refreshAddress(v.host.id);
  revalidatePath(PATH);
  return { ok: true };
}
