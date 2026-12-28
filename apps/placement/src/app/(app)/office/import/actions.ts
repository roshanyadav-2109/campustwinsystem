"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ImportRow } from "@/lib/import";

// The database matches and writes (set-based) and checks the person again every time (1156). A list from another product
// (its name filled in) is safe to repeat.
export type Counts = { inserted: number; updated: number; skipped: number; errors: number; preview: boolean; problems: string[] };
export type ImportKind = "students" | "questions";
type Answer = { inserted?: number; updated?: number; would_update?: number; skipped?: number; error_count?: number; errors?: { row: number; reason: string }[] };
type Result<T> = { error?: string; data?: T };
type Saved = { error?: string; ok?: string };

async function office() {
  const c = await getCtx();
  if (!c.isStaff) return { error: "Only the placement office can import." };
  if (c.readOnly) return { error: "The plan has ended; records can be read, not changed." };
  return { db: loose(c.db), org: c.org.id };
}
const counts = (d: Answer, preview: boolean, line: (row: number) => number): Counts => ({
  inserted: d.inserted ?? 0, updated: d.updated ?? d.would_update ?? 0, skipped: d.skipped ?? 0, errors: d.error_count ?? 0, preview,
  problems: (d.errors ?? []).slice(0, 25).map((e) => `row ${line(e.row)}: ${e.reason}`),
});

export async function previewRows(rows: ImportRow[]): Promise<Result<Counts>> {
  const o = await office();
  if (!o.db) return { error: o.error };
  const { data, error } = await o.db.rpc("import_students_sheet", { p_org: o.org, p_rows: rows.map((r) => r.v), p_apply: false });
  return error ? { error: friendly(error.message) } : { data: counts(data as Answer, true, (row) => rows[row - 1]?.line ?? row) };
}
export async function openFile(kind: ImportKind, file: string, headings: string[], targets: string[]): Promise<Result<number>> {
  const o = await office();
  if (!o.db) return { error: o.error };
  const { data, error } = await o.db.rpc("import_file_open", { p_org: o.org, p_kind: kind, p_file: file.slice(0, 200), p_headers: headings, p_matching: targets });
  return error ? { error: friendly(error.message) } : { data: data as number };
}
export async function keepStudents(file: number, rows: ImportRow[], product: string): Promise<Result<Counts>> {
  const o = await office();
  if (!o.db) return { error: o.error };
  const { data, error } = await o.db.rpc("import_keep", { p_file: file, p_rows: rows, p_product: product || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/students", "layout");
  return { data: counts(data as Answer, false, (row) => row) };
}
export async function keepQuestions(file: number, rows: ImportRow[]): Promise<Result<Counts>> {
  const o = await office();
  if (!o.db) return { error: o.error };
  const { data, error } = await o.db.rpc("question_keep", { p_file: file, p_rows: rows });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/tests", "layout");
  return { data: counts(data as Answer, false, (row) => row) };
}
export async function saveMatching(kind: ImportKind, map: Record<string, string>): Promise<void> {
  const o = await office();
  if (o.db) await o.db.rpc("import_map_save", { p_org: o.org, p_kind: kind, p_map: map });
}

export async function receivedRows(file: number): Promise<{ headings: string[]; rows: { raw: string[]; note: string | null }[] }> {
  const { db, org } = await getCtx();
  const l = loose(db);
  const { data: f } = await l.from("kept_file").select("headers").eq("org_id", org.id).eq("id", file).maybeSingle();
  const rows: { raw: string[]; note: string | null }[] = [];
  for (let from = 0; f && from < 20000; from += 1000) {
    const { data } = await l.from("kept_row").select("raw, note").eq("org_id", org.id).eq("file_id", file).order("line").range(from, from + 999);
    rows.push(...((data ?? []) as { raw: string[]; note: string | null }[]));
    if (!data || data.length < 1000) break;
  }
  return { headings: (f?.headers ?? []) as string[], rows };
}

async function save(fn: string, key: string, f: FormData): Promise<Saved> {
  const { db, org } = await getCtx();
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (/^d-\d+$/.test(k)) values[k.slice(2)] = String(v).slice(0, 4000);
  const { error } = await loose(db).rpc(fn, { p_org: org.id, [key]: Number(f.get("record")), p_values: values });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office", "layout");
  return { ok: "Saved." };
}
export async function saveDetails(_: Saved | null, f: FormData) { return save("student_detail_save", "p_student", f); }
export async function saveQuestionDetails(_: Saved | null, f: FormData) { return save("question_detail_save", "p_question", f); }
