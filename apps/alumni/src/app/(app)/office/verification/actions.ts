"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Office decisions. The database checks scope (a batch admin acts only on their batches) and writes the log.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string): ActionResult => { revalidatePath("/office", "layout"); return { ok }; };

export async function verifyMember(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const decision = str(f, "decision");
  const { error } = await loose(db).rpc("verify_member", { p_org: org.id, p_member: num(f, "id"), p_decision: decision, p_via: str(f, "via") || "office", p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done(decision === "verified" ? "Verified." : "Declined.");
}
export async function declineClaim(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("claim_decide", { p_org: org.id, p_claim: num(f, "id"), p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done("Claim declined.");
}
export async function reviewProof(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const decision = str(f, "decision");
  const { error } = await loose(db).rpc("review_proof", { p_org: org.id, p_proof: num(f, "id"), p_decision: decision, p_reason: str(f, "reason") || null });
  return error ? { error: friendly(error.message) } : done(decision === "accepted" ? "Accepted. The person is verified." : "Document not accepted.");
}
export async function mergeMembers(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("merge_members", { p_org: org.id, p_keep: num(f, "keep"), p_drop: num(f, "drop"), p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  const left = Object.values((data?.moved ?? {}) as Record<string, { left: number }>).reduce((a, x) => a + (x.left ?? 0), 0);
  return done(left ? `Merged. ${left} linked item(s), such as a cancelled donation, stay on the old record.` : "Merged.");
}
export async function verifyMany(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const ids = f.getAll("ids").map(String).filter((s) => /^\d+$/.test(s)).map(Number);
  if (!ids.length) return { error: "Tick the people to verify first." };
  const { data, error } = await loose(db).rpc("verify_members", { p_org: org.id, p_ids: ids });
  if (error) return { error: friendly(error.message) };
  const r = (data ?? {}) as { verified?: number; skipped?: number };
  return done(`Verified ${r.verified ?? 0}.${r.skipped ? ` ${r.skipped} skipped (already decided or not in your batches).` : ""}`);
}
