"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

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

// The existing importers (students, staff, library) keep their own writes; this only notes the run in the import log.
export async function noteExistingImport(kind: "students" | "staff" | "library", source: string, fileName: string, total: number, added: number, updated: number, failed: number): Promise<void> {
  const session = await getSession();
  if (!session?.staffId) return;
  const supabase = await createClient();
  await supabase.rpc("_ct_import_log" as never, { p_kind: kind, p_source: String(source).slice(0, 40), p_file: String(fileName).slice(0, 200),
    p_total: total | 0, p_added: added | 0, p_updated: updated | 0, p_failed: failed | 0 } as never);
  revalidatePath("/dashboard/settings/import");
}
