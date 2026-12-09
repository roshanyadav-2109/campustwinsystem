"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { refreshBrand } from "@/lib/brand-server";

// Closing the institution (0930): the account's main admin only; the database checks who is asking and the typed name.
export type ClosureMine = {
  account_id: string; account: string; account_status: string;
  campuses: { id: number; name: string; slug: string; status: string }[];
  closures: { id: number; kind: "campus" | "account"; label: string; status: string; status_text: string; closed_at: string; archive_after: string; reason: string }[];
};
export type ExportTable = { area: string; tbl: string; rows: number };
type Result = { ok: true; text: string } | { ok: false; error: string };

export async function getMine(): Promise<ClosureMine[]> {
  const { data } = await (await createClient()).rpc("closure_mine" as never);
  return Array.isArray(data) ? (data as ClosureMine[]) : [];
}

export async function getExportTables(closure: number): Promise<ExportTable[]> {
  const { data } = await (await createClient()).rpc("closure_export_tables" as never, { p_closure: closure } as never);
  return Array.isArray(data) ? (data as ExportTable[]) : [];
}

export async function closeMine(kind: "campus" | "account", school: number, reason: string, confirm: string): Promise<Result> {
  const { data, error } = await (await createClient()).rpc("closure_close" as never, { p_kind: kind, p_school: school, p_reason: reason, p_confirm: confirm } as never);
  const r = data as { ok?: boolean; error?: string } | null;
  if (error || !r) return { ok: false, error: "Could not close it. Try again." };
  if (r.error) return { ok: false, error: r.error };
  refreshBrand();
  revalidatePath("/dashboard", "layout");
  return { ok: true, text: "Closed. You can restore it from here during the grace period." };
}

export async function restoreMine(closure: number): Promise<Result> {
  const { data, error } = await (await createClient()).rpc("closure_restore" as never, { p_closure: closure } as never);
  const r = data as { ok?: boolean; error?: string } | null;
  if (error || !r) return { ok: false, error: "Could not restore it. Try again." };
  if (r.error) return { ok: false, error: r.error };
  refreshBrand();
  revalidatePath("/dashboard", "layout");
  return { ok: true, text: "Restored. Everyone can sign in again." };
}
