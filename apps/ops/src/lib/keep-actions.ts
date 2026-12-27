"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError } from "@/lib/act";

// Keeping what a file from another software held (1157). The database checks the person again every time.
export type KeptKind = "books" | "tags" | "items";
export type KeptRow = {
  line: number; raw: string[]; saved: boolean; note?: string; accession?: string; title?: string; name?: string; tag?: string; barcode?: string; copy_no?: string;
  extras: { heading: string; value: string }[];
};
export type KeptFile = { id: number; file_name: string | null };
type Saved = { error?: string; ok?: string };

async function db() { const ctx = await getOpsCtx(); return { ctx, ldb: loose(ctx.db) }; }

export async function remembered(kind: KeptKind): Promise<Record<string, string>> {
  const { ldb } = await db();
  const { data } = await ldb.schema("ops").from("import_map").select("heading, target").eq("kind", kind);
  return Object.fromEntries(((data ?? []) as any[]).map((m) => [m.heading, m.target]));
}
export async function keptFiles(unit: number, kind: KeptKind): Promise<KeptFile[]> {
  const { ldb } = await db();
  const { data } = await ldb.schema("ops").from("kept_file").select("id, file_name").eq("unit_id", unit).eq("kind", kind).order("id", { ascending: false }).limit(5);
  return (data ?? []) as KeptFile[];
}
export async function openFile(unit: number, kind: KeptKind, file: string, headings: string[], targets: string[]): Promise<{ error?: string; data?: number }> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const { data, error } = await ldb.rpc("ops_import_open", { p_unit: unit, p_kind: kind, p_file: file.slice(0, 200), p_headers: headings, p_matching: targets });
  return error ? { error: dbError(error, "The file could not be kept.") } : { data: Number(data) };
}
export async function keepRows(file: number, rows: KeptRow[]): Promise<{ error?: string }> {
  const { ldb } = await db();
  const { error } = await ldb.rpc("ops_import_keep", { p_file: file, p_rows: rows });
  if (error) return { error: dbError(error, "The other columns could not be kept.") };
  revalidatePath("/", "layout");
  return {};
}
export async function saveMatching(unit: number, kind: KeptKind, map: Record<string, string>): Promise<void> {
  const { ldb } = await db();
  await ldb.rpc("ops_import_map_save", { p_unit: unit, p_kind: kind, p_map: map });
}
export async function receivedRows(file: number): Promise<{ headings: string[]; rows: { raw: string[]; note: string | null }[] }> {
  const { ldb } = await db();
  const ops = () => ldb.schema("ops");
  const { data: f } = await ops().from("kept_file").select("headers").eq("id", file).maybeSingle();
  const rows: { raw: string[]; note: string | null }[] = [];
  for (let from = 0; f && from < 20000; from += 1000) {
    const { data } = await ops().from("kept_row").select("raw, note").eq("file_id", file).order("line").range(from, from + 999);
    rows.push(...((data ?? []) as { raw: string[]; note: string | null }[]));
    if (!data || data.length < 1000) break;
  }
  return { headings: (f?.headers ?? []) as string[], rows };
}
export async function saveDetails(_: Saved | null, f: FormData): Promise<Saved> {
  const { ctx, ldb } = await db();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (/^d-\d+$/.test(k)) values[k.slice(2)] = String(v).slice(0, 4000);
  const { error } = await ldb.rpc("ops_detail_save", { p_kind: String(f.get("kind")), p_record: Number(f.get("record")), p_values: values });
  if (error) return { error: dbError(error, "Could not save.") };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
