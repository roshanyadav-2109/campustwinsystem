"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string): ActionResult => { revalidatePath("/", "layout"); return { ok }; };

export async function saveBusiness(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const site = str(f, "website");
  if (site && !/^https:\/\/\S+$/.test(site)) return { error: "The website must start with https://" };
  const { error } = await loose(db).rpc("business_save", { p_org: org.id, p_id: num(f, "id"), p_name: str(f, "name"), p_industry: str(f, "industry"), p_description: str(f, "description"), p_city: str(f, "city"), p_website: site, p_email: str(f, "email"), p_phone: str(f, "phone") });
  return error ? { error: friendly(error.message) } : done("Saved. It shows to other alumni once the alumni office approves it.");
}
export async function saveOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const url = str(f, "apply_url"); const until = str(f, "valid_until");
  if (url && !/^(https:\/\/|mailto:)\S+$/.test(url)) return { error: "The link must start with https:// or mailto:" };
  const { error } = await loose(db).rpc("business_offer_save", { p_business: num(f, "business_id"), p_kind: str(f, "kind"), p_title: str(f, "title"), p_body: str(f, "body"), p_benefit: str(f, "benefit"), p_valid_until: /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : null, p_apply_url: url });
  return error ? { error: friendly(error.message) } : done("Added. It shows once the alumni office approves it.");
}
export async function closeItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("business_close", { p_kind: str(f, "kind"), p_id: num(f, "id") });
  return error ? { error: friendly(error.message) } : done("Closed.");
}
export async function moderateItem(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("business_moderate", { p_kind: str(f, "kind"), p_id: num(f, "id"), p_approve: f.get("approve") === "1", p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Done.");
}
