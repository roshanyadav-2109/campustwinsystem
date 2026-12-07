"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// Every write on the purchase pages goes through a database function (0850) that checks who may do it and keeps the rules
// (approval chain, one order per request, receipts never above what is due, stock never below zero). This only passes the
// call on, for the functions listed here, and tidies the error for the screen.
type R = { ok: true; id?: number; message?: string } | { ok: false; error: string };
const ALLOWED = new Set([
  "pur_vendor_save", "pur_vendor_status", "pur_slabs_save", "pur_setting_save", "pur_request_save", "pur_request_submit", "pur_request_decide", "pur_request_cancel",
  "pur_quote_save", "pur_quote_delete", "pur_quote_choose", "pur_po_create", "pur_po_issue", "pur_po_cancel", "pur_po_close_short", "pur_grn_create", "pur_bill_save",
  "pur_bill_pay", "pur_issue_create", "pur_issue_ack", "pur_issue_return", "pur_reorder_draft",
]);
const clean = (e: { message: string }) =>
  e.message.length < 220 && !e.message.includes("violates") && !e.message.includes("function public.") ? e.message : "That could not be saved. Try again; if it keeps failing, ask your office (see Who to contact).";

/** Calls one purchase function with named arguments (a plain object); returns the new id when the function gives one. */
export async function purchaseCall(fn: string, args: Record<string, unknown>): Promise<R> {
  if (!ALLOWED.has(fn)) return { ok: false, error: "Unknown action." };
  if (!args || typeof args !== "object" || Array.isArray(args)) return { ok: false, error: "Check what you entered." };
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Only staff use the store and purchase pages." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath("/dashboard/purchase", "layout");
  return { ok: true, id: typeof data === "number" ? data : undefined };
}
