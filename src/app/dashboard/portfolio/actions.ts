"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Student e-portfolio (0484). The database decides who may write, read and verify; files go to the
// private uploads (the same private store and key layout as leave proofs and certificates).
type Err = { ok: false; error: string };
type Done = { ok: true; message?: string } | Err;
const clean = (e: { message?: string; code?: string } | null, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message
    : e?.code === "23514" ? "Check the dates and the web address: the end can't be before the start, and links start with https://."
    : `${fallback} Try again; if it keeps failing, ask the office (see Who to contact).`;

export type PortfolioItem = {
  id: number; student_id: number; section: string; title: string; organisation: string | null; started_on: string | null; ended_on: string | null;
  description: string | null; link_url: string | null; file_key: string | null; file_name: string | null; visibility: "private" | "institution" | "shared";
  verified_at: string | null; verify_note: string | null; verifier: { full_name: string } | null;
};
export type ItemInput = { id: number | null; studentId: number; section: string; title: string; organisation: string; startedOn: string; endedOn: string;
  description: string; linkUrl: string; fileKey: string | null; fileName: string | null; visibility: string };

const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function signPortfolioFile(studentId: number, contentType: string, size: number): Promise<{ ok: true; key: string; uploadUrl: string } | Err> {
  const ext = FILE_TYPES[contentType];
  if (!ext) return { ok: false, error: "Upload a PDF, JPG, PNG or WebP file." };
  if (size > 10 * 1024 * 1024) return { ok: false, error: "The file is over 10 MB." };
  const supabase = await createClient();
  const { data: school } = await supabase.rpc("portfolio_upload_ok" as never, { p_student: studentId } as never);
  if (!school) return { ok: false, error: "Only you can add files to your portfolio." };
  const { presignPrivatePut, tenantPrefixForSchool } = await import("@/lib/r2");
  const key = `${await tenantPrefixForSchool(Number(school))}/students/${studentId}/portfolio/${crypto.randomUUID()}.${ext}`;
  return { ok: true, key, uploadUrl: await presignPrivatePut(key) };
}

export async function savePortfolioItem(input: ItemInput): Promise<{ ok: true; id: number } | Err> {
  const supabase = await createClient();
  let oldKey: string | null = null;
  if (input.id) {
    const { data } = await supabase.schema("acad" as never).from("portfolio_item" as never).select("file_key").eq("id", input.id).maybeSingle();
    oldKey = (data as { file_key: string | null } | null)?.file_key ?? null;
  }
  const { data, error } = await supabase.rpc("save_portfolio_item" as never, {
    p_id: input.id, p_student: input.studentId, p_section: input.section, p_title: input.title, p_organisation: input.organisation || null,
    p_started_on: input.startedOn || null, p_ended_on: input.endedOn || null, p_description: input.description || null, p_link_url: input.linkUrl || null,
    p_file_key: input.fileKey, p_file_name: input.fileName, p_visibility: input.visibility,
  } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the item.") };
  if (oldKey && oldKey !== input.fileKey) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(oldKey); }
  revalidatePath("/dashboard/portfolio");
  return { ok: true, id: Number(data) };
}

export async function deletePortfolioItem(id: number): Promise<Done> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("delete_portfolio_item" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove the item.") };
  if (data) { const { deletePrivate } = await import("@/lib/r2"); await deletePrivate(String(data)); }
  revalidatePath("/dashboard/portfolio");
  return { ok: true, message: "Removed." };
}

export async function setVisibility(ids: number[], visibility: "private" | "institution" | "shared"): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_portfolio_visibility" as never, { p_ids: ids, p_visibility: visibility } as never);
  if (error) return { ok: false, error: clean(error, "Could not change who sees it.") };
  revalidatePath("/dashboard/portfolio");
  return { ok: true };
}

export async function verifyItem(id: number, verified: boolean, note: string): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("verify_portfolio_item" as never, { p_id: id, p_verified: verified, p_note: note || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not record the verification.") };
  revalidatePath("/dashboard/portfolio");
  return { ok: true, message: verified ? "Verified." : "Verification removed." };
}

export async function createShare(studentId: number, days: number, label: string): Promise<{ ok: true; token: string } | Err> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_portfolio_share" as never, { p_student: studentId, p_days: days, p_label: label || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not make the link.") };
  revalidatePath("/dashboard/portfolio");
  return { ok: true, token: String(data) };
}

export async function revokeShare(id: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_portfolio_share" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not withdraw the link.") };
  revalidatePath("/dashboard/portfolio");
  return { ok: true, message: "Link withdrawn." };
}

export async function portfolioFileLink(itemId: number): Promise<{ ok: true; url: string } | Err> {
  const supabase = await createClient();
  const [{ data: key }, { data: row }] = await Promise.all([
    supabase.rpc("portfolio_file_key" as never, { p_item: itemId } as never),
    supabase.schema("acad" as never).from("portfolio_item" as never).select("file_name").eq("id", itemId).maybeSingle(),
  ]);
  if (!key) return { ok: false, error: "This file can't be opened." };
  const { presignGetNamed } = await import("@/lib/r2");
  const name = (row as { file_name: string | null } | null)?.file_name ?? `portfolio-${itemId}`;
  return { ok: true, url: await presignGetNamed(String(key), name) };
}
