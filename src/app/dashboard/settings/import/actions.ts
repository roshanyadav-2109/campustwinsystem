"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";
import { untyped } from "@/lib/data/schedule";
import { extrasOf, type ExtraDetail } from "@/lib/data/extras";

// Data import, the kinds without an importer of their own: one call to public.ct_import (0510). It runs as the signed-in
// person, so the database's row security decides every write exactly as on the regular screens. Preview (commit = false)
// writes nothing and returns each row's outcome with its problems; commit writes the good rows and logs the run.

const DB_KINDS = new Set(["classes", "programmes", "subjects", "courses", "fee_heads", "opening_balances", "marks", "results",
  "hostel_rooms", "hostel_allocations", "routes", "riders"]);

export type RowOutcome = { line: number; action: "new" | "update" | "same" | "error"; errors: string[] };
export type ImportAnswer =
  | { ok: true; rows: RowOutcome[]; added: number; updated: number; failed: number; unchanged: number }
  | { ok: false; error: string };

const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, "").slice(0, 240);

export async function ctImport(kind: string, rows: Record<string, unknown>[], commit: boolean, source: string, fileName: string): Promise<ImportAnswer> {
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Sign in again." };
  if (!DB_KINDS.has(kind)) return { ok: false, error: "This kind of import is not available." };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "There are no rows to import." };
  if (rows.length > 2000) return { ok: false, error: "Please import at most 2000 rows at a time." };
  // only short text cells and the line number go to the database
  const clean = rows.map((r) => {
    const o: Record<string, string | number> = { line: Number(r.line) || 0 };
    for (const [k, v] of Object.entries(r)) if (k !== "line" && /^[a-z_]{1,30}$/i.test(k)) o[k] = String(v ?? "").slice(0, 300);
    return o;
  });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ct_import" as never, {
    p_kind: kind, p_rows: clean, p_commit: commit === true, p_source: String(source ?? "").slice(0, 40), p_file: String(fileName ?? "").slice(0, 200),
  } as never);
  if (error) return { ok: false, error: plain(error.message || "The import didn't go through. Try again.") };
  const d = data as unknown as { rows: RowOutcome[]; added: number; updated: number; failed: number; unchanged: number };
  if (commit) revalidatePath("/dashboard/settings/import");
  return { ok: true, rows: d.rows ?? [], added: d.added ?? 0, updated: d.updated ?? 0, failed: d.failed ?? 0, unchanged: d.unchanged ?? 0 };
}

// ---------------------------------------------------------------- nothing of a file is lost (1149 to 1151)
// Every one of these runs as the signed-in person; the database decides who may, per institution.
type Fail = { ok: false; error: string };
type Answer<T> = ({ ok: true } & T) | Fail;

async function call<T>(fn: string, args: Record<string, unknown>): Promise<{ ok: true; data: T } | Fail> {
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Sign in again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: plain(error.message || "The import didn't go through. Try again.") };
  return { ok: true, data: data as unknown as T };
}

export async function openRun(kind: string, source: string, fileName: string, total: number, headings: string[], matching: Record<string, unknown>): Promise<Answer<{ run: number }>> {
  const r = await call<number>("ct_import_open", { p_kind: kind, p_source: source, p_file: fileName, p_total: total, p_headers: headings, p_matching: matching });
  return r.ok ? { ok: true, run: Number(r.data) } : r;
}

export type KeptRow = {
  line: number; raw: string[]; outcome: "new" | "update" | "same" | "error"; note?: string; entry?: string;
  who?: Record<string, string>; extras?: { heading: string; value: string; restricted: boolean }[];
};
export type Totals = { added: number; updated: number; same: number; failed: number };
export async function keepRows(run: number, rows: KeptRow[]): Promise<Answer<{ totals: Totals }>> {
  const r = await call<Totals>("ct_import_keep", { p_run: run, p_rows: rows });
  if (!r.ok) return r;
  revalidatePath("/dashboard/settings/import");
  return { ok: true, totals: r.data };
}

export type MoreOutcome = { line: number; found: boolean; unsaved?: string[]; notes?: string[] };
export async function studentsMore(rows: Record<string, unknown>[]): Promise<Answer<{ rows: MoreOutcome[] }>> {
  const r = await call<MoreOutcome[]>("ct_import_students_more", { p_rows: rows });
  return r.ok ? { ok: true, rows: r.data ?? [] } : r;
}
export async function staffDetails(rows: Record<string, string>[]): Promise<Answer<object>> {
  const r = await call<unknown>("ct_import_staff_more", { p_rows: rows });
  return r.ok ? { ok: true } : r;
}
export async function historyRows(kind: "left_students" | "past_classes", rows: Record<string, unknown>[], commit: boolean): Promise<Answer<{ rows: RowOutcome[] }>> {
  const r = await call<RowOutcome[]>(kind === "left_students" ? "ct_import_left" : "ct_import_past_classes", { p_rows: rows, p_commit: commit === true });
  return r.ok ? { ok: true, rows: r.data ?? [] } : r;
}
export async function ctImportPart(run: number, kind: string, rows: Record<string, unknown>[], source: string, fileName: string): Promise<Answer<{ rows: RowOutcome[] }>> {
  if (!DB_KINDS.has(kind)) return { ok: false, error: "This kind of import is not available." };
  const r = await call<{ rows: RowOutcome[] }>("ct_import_part", { p_run: run, p_kind: kind, p_rows: rows, p_source: source, p_file: fileName });
  return r.ok ? { ok: true, rows: r.data?.rows ?? [] } : r;
}
export async function saveMatching(kind: string, source: string, map: Record<string, string>): Promise<void> {
  await call("ct_map_save", { p_kind: kind, p_source: source, p_map: map });
}

// Which of these admission numbers belong to students who have left: the student upload never puts them back in a class.
export async function whoHasLeft(admissionNos: string[]): Promise<string[]> {
  const session = await getSession();
  if (!session?.staffId) return [];
  const supabase = await createClient();
  const list = admissionNos.slice(0, 5000), out: string[] = [];
  for (let i = 0; i < list.length; i += 300) {
    const { data } = await supabase.from("student").select("admission_no, status").in("admission_no", list.slice(i, i + 300));
    for (const s of (data ?? []) as { admission_no: string; status: string }[]) if (!["active", "suspended", "completed_pending"].includes(s.status)) out.push(s.admission_no.toUpperCase());
  }
  return out;
}

export async function booksOnFile(accessionNos: string[]): Promise<string[]> {
  const session = await getSession();
  if (!session?.staffId) return [];
  const db = await untyped();
  const list = accessionNos.slice(0, 5000), out: string[] = [];
  for (let i = 0; i < list.length; i += 300) {
    const { data } = await db.schema("ops").from("library_book").select("accession_no").in("accession_no", list.slice(i, i + 300));
    for (const b of (data ?? []) as { accession_no: string }[]) out.push(b.accession_no);
  }
  return out;
}

// The rows of an earlier file as they were received, 1000 at a time (the database shows them to the office and whoever brought them in).
export async function runRows(run: number, after: number): Promise<Answer<{ headings: string[]; rows: { line: number; raw: string[]; outcome: string; note: string | null }[] }>> {
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Sign in again." };
  const db = await untyped();
  const [{ data: r }, { data, error }] = await Promise.all([
    db.from("ct_import_run").select("headers").eq("id", run).maybeSingle(),
    db.from("ct_import_file").select("line, raw, outcome, note").eq("run_id", run).gt("line", after).order("line").limit(1000),
  ]);
  if (error) return { ok: false, error: "The rows could not be read. Try again." };
  return { ok: true, headings: ((r as { headers: string[] | null } | null)?.headers) ?? [], rows: (data ?? []) as { line: number; raw: string[]; outcome: string; note: string | null }[] };
}

// Extra details kept from the earlier software: one person's, and the office's correction or removal (a blank value removes).
export async function staffExtras(staffId: number): Promise<{ rows: ExtraDetail[]; canEdit: boolean }> {
  const session = await getSession();
  if (!session?.staffId || !Number.isInteger(staffId)) return { rows: [], canEdit: false };
  return { rows: await extrasOf("staff_id", staffId), canEdit: session.staffRole === "office" };
}
export async function saveExtra(id: number, value: string): Promise<Answer<object>> {
  const r = await call<unknown>("ct_extra_save", { p_id: id, p_value: String(value ?? "").slice(0, 4000) });
  if (!r.ok) return r;
  revalidatePath("/dashboard/students/[id]", "page");
  return { ok: true };
}
