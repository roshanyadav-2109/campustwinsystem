"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fr } from "@/lib/time";
import { adapterFor } from "@/lib/payouts";
import { testConnection } from "@/lib/payouts/server";
import type { ActionResult } from "@/components/action-form";

// Salary payments settings (owner or HR Head; the database repeats the check). Keys are written to Vault and never read back to the browser.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function savePayout(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const a = adapterFor(str(f, "provider"));
  if (!a) return { error: "Choose a provider." };
  const mode = str(f, "mode") === "live" ? "live" : "test";
  const secrets: Record<string, string> = {}, config: Record<string, string> = {};
  for (const fd of a.fields) (fd.secret ? secrets : config)[fd.key] = str(f, fd.key);
  const { error } = await loose(db).rpc("payout_save", { p_org: org.id, p_provider: a.id, p_mode: mode, p_config: config, p_secrets: secrets, p_confirm: str(f, "confirm") || null });
  if (error) return { error: fr(error.message) };
  revalidatePath("/settings/payments");
  return { ok: "Saved. Press Test connection." };
}

export async function testPayout(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error: denied } = await loose(db).rpc("payout_get", { p_org: org.id });
  if (denied) return { error: fr(denied.message) };
  const r = await testConnection(org.id);
  await loose(db).rpc("payout_note_test", { p_org: org.id, p_ok: r.ok });
  revalidatePath("/settings/payments");
  return r.ok ? { ok: r.message } : { error: r.message };
}

export async function disconnectPayout(): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("payout_disconnect", { p_org: org.id });
  if (error) return { error: fr(error.message) };
  revalidatePath("/settings/payments");
  return { ok: "Disconnected. The keys are deleted." };
}
