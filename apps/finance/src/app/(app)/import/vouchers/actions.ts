"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str, idOf, done, READ_ONLY } from "@/lib/f";
import type { ActionResult } from "@/components/action-form";

// Voucher import (0341e). Each call is one database function; the browser repeats the commit step until nothing is left.
type Res<T = unknown> = { error?: string; data?: T };

async function call<T>(fn: string, args: Record<string, unknown>): Promise<Res<T>> {
  const { db, readOnly, canWrite } = await getCtx();
  if (readOnly) return { error: READ_ONLY };
  if (!canWrite) return { error: "You can look at this but not change it." };
  const { data, error } = await loose(db).rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  return { data: data as T };
}

export async function stageVouchers(format: string, layout: string, file: string, rows: Record<string, string>[], options: { sales_account?: number | null; purchase_account?: number | null; create_parties?: boolean }): Promise<ActionResult> {
  const { org } = await getCtx();
  if (!rows.length) return { error: "The file has no rows." };
  if (rows.length > 5000) return { error: "At most 5,000 rows at a time. Split the file." };
  if (JSON.stringify(rows).length > 900_000) return { error: "The file is too large to send at once. Split it into parts of a few thousand rows." };
  const r = await call<number>("import_vouchers_stage", { p_org: org.id, p_format: format, p_layout: layout, p_rows: rows, p_file: file.slice(0, 200), p_options: options });
  if (r.error) return { error: r.error };
  return done("File read. Check the vouchers, then import.", `/import/vouchers/${r.data}`);
}

export async function commitVouchers(batch: number, post: boolean): Promise<Res<{ posted: number; drafts: number; waiting: number; errors: number; left: number }>> {
  return call("import_vouchers_commit", { p_batch: batch, p_post: post, p_limit: 60 });
}

export async function mapVchLedger(_: ActionResult, f: FormData): Promise<ActionResult> {
  const batch = idOf(str(f, "batch"));
  const name = str(f, "ledger");
  if (!batch || !name) return { error: "Unknown ledger." };
  const r = await call("import_vch_map", { p_batch: batch, p_ledger: name, p_account: idOf(str(f, "account")) });
  if (r.error) return { error: r.error };
  return done("Saved. The file was checked again.", `/import/vouchers/${batch}`);
}
