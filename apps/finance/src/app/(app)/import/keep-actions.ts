"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import { READ_ONLY } from "@/lib/f";

// Keeping what a file from another software held (1154). The database checks the person again every time.
export type KeptKind = "payers" | "vouchers" | "chart" | "parties" | "opening";
export type PayerRow = { line: number; raw: string[]; admission_no: string; name: string; class_key: string; section: string; category: string; guardian_name: string; phone: string; email: string; extras: { heading: string; value: string }[] };
export type PayerResult = { added: number; there: number; failed: number; errors: { row: number; message: string }[] };

async function call<T>(fn: string, args: (org: string) => Record<string, unknown>): Promise<{ error?: string; data?: T }> {
  const { db, org, readOnly } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  const { data, error } = await loose(db).rpc(fn, args(org.id));
  return error ? { error: friendly(error.message) } : { data: data as T };
}

export async function keptOpen(kind: KeptKind, file: string, headings: string[], targets: string[], batch: number | null) {
  return call<number>("kept_open", (org) => ({ p_org: org, p_kind: kind, p_file: file.slice(0, 200), p_headers: headings, p_matching: targets, p_batch: batch }));
}
export async function keptRows(file: number, rows: { line: number; raw: string[] }[]) {
  return call<number>("kept_rows", () => ({ p_file: file, p_rows: rows }));
}
export async function importPayerRows(file: number, rows: PayerRow[]) {
  const r = await call<PayerResult>("import_payers", () => ({ p_file: file, p_rows: rows }));
  if (!r.error) revalidatePath("/", "layout");
  return r;
}
export async function saveMatching(kind: string, map: Record<string, string>) {
  await call("import_map_save", (org) => ({ p_org: org, p_kind: kind, p_map: map }));
}

export async function receivedRows(file: number): Promise<{ headings: string[]; rows: { raw: string[]; note: string | null }[]; body: string | null; name: string | null }> {
  const { db, org } = await getCtx();
  const l = loose(db);
  const { data: f } = await l.from("kept_file").select("headers, body, file_name").eq("org_id", org.id).eq("id", file).maybeSingle();
  const rows: { raw: string[]; note: string | null }[] = [];
  for (let from = 0; f && from < 20000; from += 1000) {
    const { data } = await l.from("kept_row").select("raw, note").eq("org_id", org.id).eq("file_id", file).order("line").range(from, from + 999);
    rows.push(...((data ?? []) as { raw: string[]; note: string | null }[]));
    if (!data || data.length < 1000) break;
  }
  return { headings: (f?.headers ?? []) as string[], rows, body: f?.body ?? null, name: f?.file_name ?? null };
}

export async function saveDetails(_: { error?: string; ok?: string } | null, f: FormData): Promise<{ error?: string; ok?: string }> {
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (/^d-\d+$/.test(k)) values[k.slice(2)] = String(v).slice(0, 4000);
  const r = await call("payer_detail_save", (org) => ({ p_org: org, p_payer: Number(f.get("payer")), p_values: values }));
  if (r.error) return { error: r.error };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
