"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { isPending } from "@/lib/ledger";
import { str, idOf, done, READ_ONLY } from "@/lib/f";
import type { ActionResult } from "@/components/action-form";

// Package F: import steps. Each call is one database function (they fit the 8 s limit); the browser repeats the voucher step until nothing is left.
type Res<T = unknown> = { ok?: string; error?: string; data?: T };

async function call<T>(fn: string, args: Record<string, unknown>): Promise<Res<T>> {
  const { db, readOnly, canWrite } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  if (!canWrite) return { error: "You can look at this but not change it." };
  const { data, error } = await loose(db).rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  return { data: data as T };
}

export async function stageCsv(kind: "chart" | "parties" | "opening", fy: string | null, file: string, rows: Record<string, string>[]): Promise<ActionResult> {
  const { org } = await getCtx();
  if (!rows.length) return { error: "The file has no rows." };
  if (rows.length > 5000) return { error: "At most 5,000 rows at a time. Split the file." };
  const r = await call<number>("import_csv_stage", { p_org: org.id, p_kind: kind, p_rows: rows, p_file: file.slice(0, 200), p_fy: fy });
  if (r.error) return { error: r.error };
  return done("File read. Check the rows, then import.", `/import/${r.data}`);
}

export async function commitCsv(_: ActionResult, f: FormData): Promise<ActionResult> {
  const b = idOf(str(f, "batch"));
  if (!b) return { error: "Unknown import." };
  const r = await call<string>("import_csv_commit", { p_batch: b });
  if (r.error) return { error: r.error };
  if (isPending(r.data)) return done("Opening balances wait for approval. Ask the approver, then press Import again.", `/import/${b}`);
  return done(r.data && r.data !== "ok" ? `Imported. Opening voucher ${r.data}.` : "Imported.", `/import/${b}`);
}

export async function cancelImport(_: ActionResult, f: FormData): Promise<ActionResult> {
  const b = idOf(str(f, "batch"));
  if (!b) return { error: "Unknown import." };
  const r = await call("import_cancel", { p_batch: b });
  if (r.error) return { error: r.error };
  return done("Import cancelled.", "/import");
}

export async function tallyMasters(batch: number): Promise<Res<{ accounts: number; parties: number; errors: number }>> {
  return call("import_tally_masters", { p_batch: batch });
}
export async function tallyOpenings(batch: number, fy: string): Promise<Res<string>> {
  return call("import_tally_openings", { p_batch: batch, p_fy: fy });
}
export async function tallyVouchers(batch: number): Promise<Res<{ posted: number; errors: number; waiting: number; left: number }>> {
  return call("import_tally_vouchers", { p_batch: batch, p_limit: 150 });
}

export async function mapLedger(_: ActionResult, f: FormData): Promise<ActionResult> {
  const row = idOf(str(f, "row")), batch = idOf(str(f, "batch"));
  if (!row) return { error: "Unknown ledger." };
  const r = await call("import_map_ledger", { p_row: row, p_account: idOf(str(f, "account")) });
  if (r.error) return { error: r.error };
  return done("Saved.", `/import/${batch}`);
}
