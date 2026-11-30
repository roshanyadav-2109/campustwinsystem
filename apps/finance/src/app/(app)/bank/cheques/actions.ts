"use server";
import { revalidatePath } from "next/cache";
import { bankCtx, READ_ONLY } from "@/lib/bank/ctx";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

// Records the cheque (number, payee, amount, date) and opens the print layout. It moves no money: record the payment in Payments as usual.
export async function recordCheque(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const bank = str(f, "bank"), no = str(f, "no").replace(/\s/g, ""), payee = str(f, "payee"), date = str(f, "date");
  const amount = Number(str(f, "amount").replace(/,/g, ""));
  if (!/^\d{1,15}$/.test(bank)) return { error: "Choose the bank account." };
  if (!/^\d{1,12}$/.test(no)) return { error: "The cheque number is digits only (usually 6)." };
  if (!payee) return { error: "Who is the cheque to?" };
  if (!isDay(date)) return { error: "Choose the cheque date." };
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) return { error: "Enter the amount in rupees, up to two decimals." };
  const { data, error } = await loose(ctx.db).rpc("cheque_record", { p_org: ctx.org.id, p_bank: Number(bank), p_no: no, p_payee: payee, p_amount: amount, p_date: date, p_ac_payee: f.get("ac") === "on", p_voucher: null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/bank/cheques");
  return { ok: "Cheque recorded.", go: `/print/cheque/${data}` };
}

export async function voidCheque(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await bankCtx("manage");
  if (ctx.readOnly) return { error: READ_ONLY };
  const id = str(f, "id");
  if (!/^\d{1,15}$/.test(id)) return { error: "Not found." };
  const { error } = await loose(ctx.db).rpc("cheque_void", { p_id: Number(id), p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/bank/cheques");
  return { ok: "Cheque marked void." };
}
