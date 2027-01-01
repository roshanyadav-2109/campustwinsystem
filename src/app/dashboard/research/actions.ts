"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type R = { ok: true; message: string; id?: number } | { ok: false; error: string };
const clean = (e: { message: string; code?: string }, f: string) => (e.code === "P0001" ? e.message : `${f} Try again; if it keeps failing, ask the IQAC.`);
async function call(fn: string, args: Record<string, unknown>, fail: string, done: (data: unknown) => string): Promise<R> {
  const { data, error } = await (await createClient()).rpc(fn as never, args as never);
  if (error) return { ok: false, error: clean(error, fail) };
  revalidatePath("/dashboard/research"); revalidatePath("/dashboard/accreditation");
  return { ok: true, message: done(data), id: typeof data === "number" ? data : undefined };
}

export async function saveResearch(id: number | null, p: Record<string, unknown>): Promise<R> {
  return call("research_save", { p_id: id, p }, "It was not saved.", () => "Saved. It now waits to be confirmed.");
}
export async function decideResearch(ids: number[], confirm: boolean, note: string): Promise<R> {
  return call("research_decide", { p_ids: ids, p_confirm: confirm, p_note: note || null }, "That did not go through.", () => (confirm ? "Confirmed." : "Sent back."));
}
export async function removeResearch(id: number): Promise<R> {
  return call("research_remove", { p_id: id }, "Couldn't remove it. Please try again.", () => "Removed.");
}
export async function setResearchCell(staffId: number, on: boolean): Promise<R> {
  return call("research_cell_set", { p_staff: staffId, p_on: on }, "That did not go through.", () => (on ? "Added to the research cell." : "Removed from the research cell."));
}

const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
export async function signResearchUpload(id: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | { ok: false; error: string }> {
  const ext = TYPES[contentType];
  if (!ext) return { ok: false, error: "The proof is a PDF, JPG or PNG file." };
  if (size > 10 * 1024 * 1024) return { ok: false, error: "The file is over 10 MB." };
  const { data: school } = await (await createClient()).rpc("research_upload_ok" as never, { p_id: id } as never);
  if (!school) return { ok: false, error: "Only the people named on this record can add its proof." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(Number(school))}/research/item-${id}/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}
export async function setResearchProof(id: number, key: string): Promise<R> {
  return call("research_set_proof", { p_id: id, p_key: key }, "Couldn't save your proof. Please try again.", () => "Proof added.");
}
export async function researchProofLink(id: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const { data, error } = await (await createClient()).rpc("research_proof_key" as never, { p_id: id } as never);
  if (error || !data) return { ok: false, error: "You can't open this proof" };
  const { presignGet } = await import("@/lib/r2");
  return { ok: true, url: await presignGet(String(data)) };
}
