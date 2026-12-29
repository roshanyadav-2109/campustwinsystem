"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { gate } from "@/lib/support";
import { listModels, testAi, type AiKey } from "@/core/ai/ask";
import type { LinkResult } from "@/app/console/link-actions";

// AI keys of our own company (1173). Owners only. A key goes straight into the vault: it is never logged, never shown again and never sent back to the browser.
const core = () => (createAdminClient() as any).schema("core");
const plain = (m: string) => (/check constraint/i.test(m) ? "The address or the model has letters that are not allowed." : m.replace(/^.*?ERROR:\s*/i, "").slice(0, 240)).replace(/\.?$/, ".");
const KINDS = new Set(["gemini", "openai", "claude", "other", "bolna"]);
const txt = (f: FormData, k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);
const num = (f: FormData, k: string) => { const v = Number(f.get(k)); return Number.isSafeInteger(v) && v > 0 ? v : null; };
const done = () => revalidatePath("/console/owner/ai");

async function test(id: number, by: string): Promise<LinkResult> {
  const { data: k, error } = await core().rpc("ai_test_begin", { p_id: id, p_by: by });
  if (error || !k) return { ok: false, message: plain(error?.message ?? "This key was removed") };
  const { data: j } = await core().from("ai_job").select("max_minutes").eq("feature", "ai_calling").maybeSingle();
  const r = await testAi(k as AiKey, Number(j?.max_minutes ?? 5));
  await core().rpc("ai_test_end", { p_id: id, p_ok: r.ok, p_note: r.note });
  return { ok: r.ok, message: `${r.note}.` };
}
export async function saveAiKey(_: LinkResult, f: FormData): Promise<LinkResult> {
  const id = num(f, "id"), kind = txt(f, "kind", 20), name = txt(f, "name", 60);
  const u = await gate("settings", "ai", id ? "change ai key" : "add ai key", name, { kind, model: txt(f, "model", 120), new_key: !!txt(f, "secret", 10) });
  if (!u) return { ok: false, message: "Only an Owner can do this." };
  const from = txt(f, "from_number", 20).replace(/[\s-]/g, "");
  if (from && !/^\+\d{10,15}$/.test(from)) return { ok: false, message: "Write the calling number with its country code, like +918012345678." };
  const { data, error } = await core().rpc("ai_key_save", { p_by: u.email, p: { id, kind, name, secret: txt(f, "secret", 4000), base_url: txt(f, "base_url", 300), model: txt(f, "model", 120),
    config: kind === "bolna" ? { agent_id: txt(f, "agent_id", 36), ...(from ? { from_number: from } : {}) } : {} } });
  if (error) return { ok: false, message: plain(error.message) };
  const r = await test(Number(data), u.email);
  done();
  return r?.ok ? { ok: true, message: "Saved, and it works." } : { ok: false, message: `Saved, but it does not work yet. ${r?.message ?? ""}` };
}
export async function testAiKey(_: LinkResult, f: FormData): Promise<LinkResult> {
  const id = num(f, "id"), u = await gate("settings", "ai", "test ai key", String(id));
  if (!u || !id) return { ok: false, message: "Only an Owner can do this." };
  const r = await test(id, u.email); done(); return r;
}
export async function dropAiKey(_: LinkResult, f: FormData): Promise<LinkResult> {
  const id = num(f, "id"), u = await gate("settings", "ai", "remove ai key", String(id));
  if (!u || !id) return { ok: false, message: "Only an Owner can do this." };
  const { error } = await core().rpc("ai_key_drop", { p_id: id });
  if (error) return { ok: false, message: plain(error.message) };
  done(); return { ok: true, message: "Removed." };
}
export async function setAiJob(_: LinkResult, f: FormData): Promise<LinkResult> {
  const feature = txt(f, "feature", 30), key = num(f, "key"), price = Number(f.get("price")), paise = Number.isFinite(price) && price > 0 ? Math.round(price * 100) : null;
  const u = await gate("settings", "ai", "ai job", feature, { key, paise });
  if (!u) return { ok: false, message: "Only an Owner can do this." };
  if (paise && paise > 100000) return { ok: false, message: "Enter a price up to ₹1,000 a minute." };
  const { error } = await core().rpc("ai_job_set", { p_feature: feature, p_key: key, p_paise_per_minute: paise, p_max_minutes: num(f, "max"), p_by: u.email });
  if (error) return { ok: false, message: plain(error.message) };
  done(); return { ok: true, message: "Saved." };
}
/** The models a key may use. With a key just typed, or the saved one of the same company and address. */
export async function findModels(p: { id: number | null; kind: string; base_url: string; secret: string }): Promise<{ models: string[]; error?: string }> {
  const u = await gate("settings", "ai", "list ai models", p.kind);
  if (!u) return { models: [], error: "Only an Owner can do this." };
  const kind = String(p.kind), base = String(p.base_url ?? "").trim().replace(/\/+$/, "") || null; let secret = String(p.secret ?? "").trim();
  if (!KINDS.has(kind)) return { models: [], error: "Choose the company." };
  if (kind === "other" && !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~/-]*)?$/.test(base ?? "")) return { models: [], error: "Enter the address first, starting with https://" };
  if (!secret && p.id) {
    const { data: k } = await core().rpc("ai_test_begin", { p_id: Number(p.id), p_by: u.email });
    if (k && k.kind === kind && (k.base_url ?? null) === (kind === "other" ? base : null)) secret = k.secret;
  }
  if (!secret) return { models: [], error: "Enter the key first." };
  const r = await listModels({ kind: kind as AiKey["kind"], base_url: base, model: null, secret });
  return r.error ? { models: [], error: `${r.error}.` } : r.models.length ? r : { models: [], error: "No list came back. Type the model's name." };
}
