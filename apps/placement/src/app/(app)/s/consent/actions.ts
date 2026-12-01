"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

export async function setConsent(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const scope = String(f.get("scope") ?? "");
  const on = f.get("on") === "1";
  const { error } = await loose(db).rpc("consent_set", { p_org: org.id, p_drive: Number(f.get("drive")), p_scopes: [scope], p_granted: on });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/consent");
  return { ok: on ? "Shared with the company for this drive." : "Withdrawn. The company can no longer see it." };
}

export async function askData(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const kind = f.get("kind") === "erase" ? "erase" : "export";
  const { error } = await loose(db).rpc("data_request_create", { p_org: org.id, p_kind: kind, p_reason: String(f.get("reason") ?? "") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/s/consent");
  return { ok: "Request sent to your placement office." };
}
