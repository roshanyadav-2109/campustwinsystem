"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { toRows } from "@/lib/import";
import type { ActionResult } from "@/components/action-form";

export type ImportResult = ActionResult & { counts?: { inserted: number; updated: number; skipped: number; errors: number; preview: boolean }; problems?: string[] };
type Prev = ImportResult | null;

// Rows go to the database 500 at a time; the database does the matching and the writing (set-based).
async function run(f: FormData, apply: boolean): Promise<ImportResult> {
  const { db, org } = await getCtx();
  const product = String(f.get("product") ?? "").trim().toLowerCase();
  const text = String(f.get("rows") ?? "");
  if (!text.trim()) return { error: "Paste the list or choose a file." };
  const grad = !!product;
  const { rows, error: bad } = toRows(text, grad);
  if (bad) return { error: bad };
  let inserted = 0, updated = 0, skipped = 0, errors = 0; const problems: string[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const { data, error } = await loose(db).rpc(grad ? "import_graduates" : "import_members", grad ? { p_org: org.id, p_source_product: product, p_rows: chunk } : { p_org: org.id, p_rows: chunk, p_apply: apply });
    if (error) return { error: `${i ? `Imported up to row ${i + 1}, then stopped: ` : ""}${friendly(error.message)}` };
    inserted += data.inserted ?? 0; updated += data.updated ?? data.would_update ?? 0; skipped += data.skipped ?? 0; errors += data.error_count ?? 0;
    for (const e of (data.errors ?? []) as { row: number; reason: string }[]) if (problems.length < 25) problems.push(`row ${e.row + i}: ${e.reason}`);
  }
  if (apply) revalidatePath("/office", "layout");
  return { ok: apply ? `Imported ${inserted} new, updated ${updated}.` : undefined, counts: { inserted, updated, skipped, errors, preview: !apply }, problems };
}
export async function previewImport(_: Prev, f: FormData): Promise<ImportResult> {
  if (String(f.get("product") ?? "").trim()) return { error: "Preview is for office lists. A graduate list from another product is applied directly (it is safe to repeat)." };
  return run(f, false);
}
export async function applyImport(_: Prev, f: FormData): Promise<ImportResult> { return run(f, true); }

export async function runImport(_: Prev, f: FormData): Promise<ImportResult> {
  return String(f.get("mode")) === "apply" ? applyImport(_, f) : previewImport(_, f);
}
