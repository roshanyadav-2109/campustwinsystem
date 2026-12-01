"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Attach an alumni referral offer to a placement job, or mark it forwarded / closed (plc.link_referral_set, 0593).
export async function setReferral(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const job = Number(f.get("job")) || null;
  const status = String(f.get("status") ?? "") || null;
  const { data, error } = await (db as any).schema("plc").rpc("link_referral_set", { p_org: org.id, p_id: Number(f.get("id")), p_job: job, p_status: status });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath("/office/alumni-referrals");
  return { ok: "Saved" };
}
