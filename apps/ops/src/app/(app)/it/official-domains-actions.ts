"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// Replace the institution's official email domains (public.official_domains_set, 0988: the main admin or the IT coordinator only).
export async function setOfficialDomains(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  const orgId = ctx.orgId;
  if (!orgId) return { error: "This campus has no organisation record yet." };
  const list = String(f.get("domains") ?? "").split(/[\r\n,;\s]+/).map((d) => d.trim()).filter(Boolean);
  const { data, error } = await (ctx.db as any).schema("public").rpc("official_domains_set", { p_org: orgId, p_domains: list });
  if (error) return { error: "That could not be saved. Try again." };
  if (data) return { error: String(data) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
