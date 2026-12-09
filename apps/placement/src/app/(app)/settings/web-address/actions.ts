"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { forgetAddress, refreshAddress } from "@/lib/web-address";
import type { ActionResult } from "@/components/action-form";

// Settings > Web address (0901): the organisation's own Placement address. The database decides who may change it (the
// account's main admin only) and logs every change; the server then does the Cloudflare part.
const PATH = "/settings/web-address";
const FAILED = "That did not work. Please try again.";

export async function saveAddress(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await (db as any).schema("public").rpc("web_address_set", { p_product: "placement", p_org: org.id, p_hostname: String(f.get("hostname") ?? "") });
  if (error || !data) return { error: FAILED };
  if (data.error) return { error: String(data.error) };
  await forgetAddress(data.old);
  if (data.id) await refreshAddress(Number(data.id));
  revalidatePath(PATH);
  return { ok: "Saved. Now add the DNS record." };
}

export async function removeAddress(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await (db as any).schema("public").rpc("web_address_remove", { p_product: "placement", p_org: org.id });
  if (error || !data) return { error: FAILED };
  if (data.error) return { error: String(data.error) };
  await forgetAddress(data.old);
  revalidatePath(PATH);
  return { ok: "Removed. People use our address." };
}

export async function chooseAddress(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const own = f.get("use") === "own";
  const { data, error } = await (db as any).schema("public").rpc("web_address_choose", { p_product: "placement", p_org: org.id, p_use_own: own, p_send_ours: false });
  if (error || !data) return { error: FAILED };
  if (data.error) return { error: String(data.error) };
  revalidatePath(PATH);
  return { ok: !own ? "Saved. People use our address." : data.in_use ? "Saved. Your address is now the main one." : "Saved. It starts once your address is live." };
}

export async function checkAddress(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data } = await (db as any).schema("public").rpc("web_address_get", { p_product: "placement", p_org: org.id });
  if (!data?.host) return { error: "Add your address first." };
  if (!data.me_main) return { error: "Only the main admin can check the address." };
  await refreshAddress(Number(data.host.id));
  revalidatePath(PATH);
  return { ok: "Checked." };
}
