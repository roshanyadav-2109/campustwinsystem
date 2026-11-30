"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { deleteObject, storageReady } from "@/lib/r2";
import type { ActionResult } from "@/components/action-form";

// Candidate-facing offer link, and the confirmed erase. (Kept apart from actions.ts.)

// Makes the link for an offer. The address is shown once; only a hash of it is kept.
export async function createOfferLink(offerId: number, days: number): Promise<{ error: string } | { link: string; days: number }> {
  const ctx = await getCtx();
  if (!Number.isInteger(offerId) || offerId <= 0 || !Number.isInteger(days)) return { error: "Choose an offer and the number of days." };
  if (!ctx.brand.sub) return { error: "Set a sub-address in Settings, Branding first. The link uses it." };
  const { data, error } = await loose(ctx.db).rpc("create_offer_link", { p_offer: offerId, p_days: days });
  if (error || typeof data !== "string") return { error: friendly(error?.message) };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return { error: "The link could not be made." };
  revalidatePath("/", "layout");
  return { link: `${host.startsWith("localhost") ? "http" : "https"}://${host}/careers/${ctx.brand.sub}/offer/${data}`, days };
}

export async function revokeOfferLinks(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = Number(String(f.get("id") ?? ""));
  if (!Number.isInteger(id) || id <= 0) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("revoke_offer_links", { p_offer: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "The link no longer works." };
}

// Erase a candidate for good, after typing the word ERASE.
export async function eraseApplicantConfirmed(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const id = Number(String(f.get("id") ?? ""));
  if (!Number.isInteger(id) || id <= 0) return { error: "Not found." };
  const confirm = String(f.get("confirm") ?? "").trim();
  if (confirm.toUpperCase() !== "ERASE") return { error: "Type ERASE to confirm." };
  const { error } = await db.rpc("erase_applicant_confirmed", { p_applicant: id, p_confirm: confirm });
  if (error) return { error: friendly(error.message) };
  if (storageReady()) {
    const { data } = await db.rpc("pending_purge", { p_org: ctx.org.id, p_limit: 25 });
    const keys = (data as string[] | null) ?? [];
    if (keys.length) {
      await Promise.all(keys.map((k) => deleteObject(k)));
      await db.rpc("ack_purge", { p_org: ctx.org.id, p_keys: keys });
    }
  }
  revalidatePath("/", "layout");
  return { go: "/recruitment" };
}
