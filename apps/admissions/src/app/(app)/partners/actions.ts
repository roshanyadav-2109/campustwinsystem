"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function savePartner(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const p = { id: str(f, "id") || null, name: str(f, "name"), firm: str(f, "firm"), email: str(f, "email"), phone: str(f, "phone"), city: str(f, "city"),
    commission_kind: str(f, "commission_kind"), commission_value: str(f, "commission_value").replace(/[, ]/g, ""), commission_on: str(f, "commission_on"), status: str(f, "status") || "active", notes: str(f, "notes") };
  if (p.name.length < 2) return { error: "Enter the partner's name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) return { error: "Enter the partner's email: they sign in with it." };
  const { data, error } = await loose(ctx.db).rpc("save_partner", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/partners");
  return p.id ? { ok: "Saved." } : { ok: "Partner added.", go: `/partners/${data}` };
}

// An access link (7 days), shown once in the address fragment (never sent to a server again).
export async function makeAccessLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = str(f, "id");
  if (!/^\d{1,18}$/.test(id)) return { error: "Partner not found." };
  if (!ctx.publicCode) return { error: "Set up the institution first." };
  const { data, error } = await loose(ctx.db).rpc("partner_access_link", { p_org: ctx.org.id, p_partner: Number(id) });
  if (error) return { error: friendly(error.message) };
  const host = (await headers()).get("host") ?? "";
  return { ok: "Access link made.", go: `/partners/${id}#link=${encodeURIComponent(`https://${host}/partner/${ctx.publicCode}/enter/${data}`)}` };
}
