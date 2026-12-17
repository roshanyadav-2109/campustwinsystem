"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function savePartner(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const url = str(f, "referral_url");
  if (url && !/^https:\/\/\S{3,400}$/.test(url)) return { error: "The link must start with https://" };
  const p = { id: str(f, "id") || null, name: str(f, "name"), kind: str(f, "kind"), offer_text: str(f, "offer_text"), referral_url: url, contact_email: str(f, "contact_email"),
    min_amount: str(f, "min_amount").replace(/[, ]/g, ""), max_amount: str(f, "max_amount").replace(/[, ]/g, ""), is_active: f.get("is_active") === "on" };
  if (p.name.length < 2) return { error: "Name the partner." };
  const { error } = await loose(ctx.db).rpc("save_loan_partner", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/offers/loans");
  return { ok: p.id ? "Saved." : "Partner added." };
}

export async function updateLoan(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = str(f, "id");
  if (!/^\d{1,18}$/.test(id)) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("loan_update", { p_org: ctx.org.id, p_request: Number(id), p: { status: str(f, "status"), partner_ref: str(f, "partner_ref"), note: str(f, "note") } });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/offers/loans");
  return { ok: "Saved." };
}
