"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const num = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };

// New keys and secrets come back in the address fragment (#key= / #secret=), shown once by <OnceSecret/>.
export async function createApiKey(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const exp = str(f, "expires");
  const { data, error } = await loose(db).rpc("api_key_create", {
    p_org: org.id, p_name: str(f, "name"), p_scopes: f.getAll("scope").map(String), p_ip_allow: str(f, "ip").split(/[\s,]+/).filter(Boolean),
    p_expires: exp ? new Date(exp + "T23:59:59+05:30").toISOString() : null, p_rate: num(f, "rate") ?? 300,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/developer");
  return { ok: "Key created. Copy it now; it is shown once.", go: `/office/developer?r=${Date.now()}#key=${encodeURIComponent((data as { key: string }).key)}` };
}

export async function revokeApiKey(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("api_key_revoke", { p_org: org.id, p_id: num(f, "id") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/developer");
  return { ok: "Key revoked." };
}

export async function addWebhook(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("webhook_endpoint_add", { p_org: org.id, p_url: str(f, "url"), p_events: f.getAll("event").map(String), p_desc: str(f, "description") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/developer");
  return { ok: "Address added. Copy the signing secret now; it is shown once.", go: `/office/developer?r=${Date.now()}#secret=${encodeURIComponent((data as { secret: string }).secret)}` };
}

export async function webhookAction(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id"), what = str(f, "do");
  const l = loose(db);
  let r: { data: unknown; error: { message: string } | null };
  if (what === "test") r = await l.rpc("webhook_test", { p_org: org.id, p_id: id });
  else if (what === "remove") r = await l.rpc("webhook_endpoint_remove", { p_org: org.id, p_id: id });
  else if (what === "on" || what === "off") r = await l.rpc("webhook_endpoint_update", { p_org: org.id, p_id: id, p_events: null, p_active: what === "on" });
  else if (what === "redeliver") r = await l.rpc("webhook_redeliver", { p_org: org.id, p_delivery: id });
  else if (what === "rotate") {
    r = await l.rpc("webhook_endpoint_rotate", { p_org: org.id, p_id: id });
    if (!r.error) { revalidatePath("/office/developer"); return { ok: "New secret made. Copy it now.", go: `/office/developer?r=${Date.now()}#secret=${encodeURIComponent(String(r.data))}` }; }
  } else r = await l.rpc("webhook_sweep", { p_org: org.id });
  if (r.error) return { error: friendly(r.error.message) };
  revalidatePath("/office/developer");
  return { ok: "Done." };
}
