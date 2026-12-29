"use server";
import { revalidatePath } from "next/cache";
import { poBillCtx } from "@/lib/po-bills";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Every action runs as the signed-in person; the database functions (0850) check the role, the order and the amounts again.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const day = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

async function run(fn: string, args: Record<string, unknown>, ok: string): Promise<ActionResult> {
  const ctx = await poBillCtx();
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
  if (!ctx.caps.setup) return { error: "You can look at this but not change it." };
  const { error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/purchase-bills", "layout");
  return { ok };
}

export async function recordBill(_: ActionResult, f: FormData): Promise<ActionResult> {
  const po = idOf(str(f, "po_id"));
  if (!po) return { error: "Choose the order." };
  const voucher = idOf(str(f, "voucher_id"));
  if (f.get("books") === "1") {
    if (!voucher) return { error: "Choose the recorded bill to link. Make it in Bills first if it is not there." };
    return run("po_bill_save", { p: { po_id: po, voucher_id: voucher, note: str(f, "note") } }, "Bill linked to the order.");
  }
  const amount = Number(str(f, "amount").replace(/,/g, ""));
  const date = str(f, "bill_date");
  if (!str(f, "bill_no")) return { error: "Enter the bill number." };
  if (!day(date)) return { error: "Enter the bill date." };
  if (!(amount > 0)) return { error: "Enter the bill amount in rupees." };
  return run("po_bill_save", { p: { po_id: po, bill_no: str(f, "bill_no"), bill_date: date, amount, note: str(f, "note") } }, "Bill recorded.");
}

export async function markPaid(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  const on = str(f, "paid_on");
  if (!id) return { error: "Choose the bill." };
  if (!day(on)) return { error: "Enter the date it was paid." };
  return run("po_bill_pay", { p_id: id, p_reference: str(f, "reference"), p_paid_on: on }, "Marked paid.");
}

export async function removeBill(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Choose the bill." };
  return run("po_bill_delete", { p_id: id }, "Bill removed.");
}

export async function linkVendor(_: ActionResult, f: FormData): Promise<ActionResult> {
  const vendor = idOf(str(f, "vendor_id"));
  if (!vendor) return { error: "Choose the supplier." };
  return run("po_vendor_link_save", { p_vendor: vendor, p_party: idOf(str(f, "party_id")) }, "Supplier linked to your Finance supplier list.");
}
