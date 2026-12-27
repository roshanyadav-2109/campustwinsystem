"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";

// Keeping what a file from another software held (1153). The database checks the person again every time.
export type ImportKind = "employees" | "opening";
export type KeptRow = { line: number; raw: string[]; outcome: "saved" | "error"; note?: string; code?: string; name?: string; extras: { heading: string; value: string }[] };

export async function keepImport(job: number, kind: ImportKind, headings: string[], targets: string[], rows: KeptRow[]): Promise<{ error?: string }> {
  const { db } = await getCtx();
  if (!Number.isInteger(job) || !Array.isArray(rows) || rows.length > 200) return { error: "Send up to 200 rows at a time." };
  const { error } = await loose(db).rpc("import_keep", { p_job: job, p_kind: kind, p_headers: headings, p_matching: targets, p_rows: rows });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return {};
}

export async function saveMatching(kind: ImportKind, map: Record<string, string>): Promise<void> {
  const { db, org } = await getCtx();
  await loose(db).rpc("import_map_save", { p_org: org.id, p_kind: kind, p_map: map });
}

export async function receivedRows(job: number): Promise<{ headings: string[]; rows: { raw: string[]; note: string | null }[] }> {
  const { db, org } = await getCtx();
  const l = loose(db);
  const { data: j } = await l.from("import_job").select("headers").eq("org_id", org.id).eq("id", job).maybeSingle();
  const rows: { raw: string[]; note: string | null }[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await l.from("import_file").select("raw, note").eq("job_id", job).order("line").range(from, from + 999);
    rows.push(...((data ?? []) as { raw: string[]; note: string | null }[]));
    if (!data || data.length < 1000) break;
  }
  return { headings: (j?.headers ?? []) as string[], rows };
}

export async function saveDetails(_: { error?: string; ok?: string } | null, f: FormData): Promise<{ error?: string; ok?: string }> {
  const { db } = await getCtx();
  const employee = Number(f.get("employee"));
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (/^d-\d+$/.test(k)) values[k.slice(2)] = String(v).slice(0, 4000);
  const { error } = await loose(db).rpc("detail_save", { p_employee: employee, p_values: values });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}
