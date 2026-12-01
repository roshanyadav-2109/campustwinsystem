"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { toRows } from "@/lib/import";
import type { ActionResult } from "@/components/action-form";

export type ImportResult = ActionResult & { counts?: { inserted: number; updated: number; skipped: number; errors: number; preview: boolean }; problems?: string[] };
type Prev = ImportResult | null;

// Rows go to the database 500 at a time; the database matches and writes (set-based). A list from another product
// (Source product filled in) goes to the hook plc.import_students and is safe to repeat.
async function run(f: FormData, apply: boolean): Promise<ImportResult> {
  const { db, org, isStaff, readOnly } = await getCtx();
  if (!isStaff) return { error: "Only the placement office can import students." };
  if (readOnly) return { error: "The plan has ended; records can be read, not changed." };
  const product = String(f.get("product") ?? "").trim().toLowerCase();
  const text = String(f.get("rows") ?? "");
  if (!text.trim()) return { error: "Paste the list or choose a file." };
  const { rows, error: bad } = toRows(text, !!product);
  if (bad) return { error: bad };
  let inserted = 0, updated = 0, skipped = 0, errors = 0; const problems: string[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const { data, error } = product
      ? await loose(db).rpc("import_students", { p_org: org.id, p_source_product: product, p_rows: chunk })
      : await loose(db).rpc("import_students_sheet", { p_org: org.id, p_rows: chunk, p_apply: apply });
    if (error) return { error: `${i ? `Imported up to row ${i + 1}, then stopped: ` : ""}${friendly(error.message)}` };
    inserted += data.inserted ?? 0; updated += data.updated ?? data.would_update ?? 0; skipped += data.skipped ?? 0; errors += data.error_count ?? 0;
    for (const e of (data.errors ?? []) as { row: number; reason: string }[]) if (problems.length < 50) problems.push(`line ${e.row + i + 1} (counting the header): ${e.reason}`);
  }
  if (apply) revalidatePath("/office/students", "layout");
  return { ok: apply ? `Imported ${inserted} new, updated ${updated}.` : undefined, counts: { inserted, updated, skipped, errors, preview: !apply }, problems };
}

export async function runImport(_: Prev, f: FormData): Promise<ImportResult> {
  const apply = String(f.get("mode")) === "apply";
  if (!apply && String(f.get("product") ?? "").trim()) return { error: "Preview is for office lists. A list from another product is applied directly (repeating it changes nothing)." };
  return run(f, apply);
}
