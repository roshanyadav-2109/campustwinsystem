"use server";
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";

// Every write of the store and purchase pages is a database function of migration 0850 (it checks who may do it and keeps the
// rules: the approval chain, one order per request, receipts never above what is due, stock never below zero). This passes the
// call on for the functions listed, with the person's own session, and tidies the error.
//   a_<name>   a plain argument (empty becomes null)         j_<name>   a JSON argument (a list or an object)
//   o_<key>    one key of the object argument p (empty = null)   oa_<key>  a comma list kept as a list in p
//   go         a page to open after (the new id replaces {id})   ok   the message to show
const ALLOWED = new Set([
  "pur_vendor_save", "pur_vendor_status", "pur_slabs_save", "pur_setting_save", "pur_approvals_set", "pur_request_save", "pur_request_submit", "pur_request_decide", "pur_request_cancel",
  "pur_quote_save", "pur_quote_delete", "pur_quote_choose", "pur_po_create", "pur_po_issue", "pur_po_cancel", "pur_po_close_short", "pur_grn_create",
  "pur_issue_create", "pur_issue_ack", "pur_issue_return", "pur_reorder_draft",
]);

export async function purCall(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getOpsCtx();
  if (ctx.readOnly) return { error: "You can look here, but not change anything." };
  const fn = str(f, "fn");
  if (!ALLOWED.has(fn)) return { error: "Unknown action." };
  const args: Record<string, unknown> = {};
  const obj: Record<string, unknown> = {};
  for (const [k, v] of f.entries()) {
    const s = typeof v === "string" ? v.trim() : "";
    if (k.startsWith("a_")) args[k.slice(2)] = s === "" ? null : s;
    else if (k.startsWith("oa_")) obj[k.slice(3)] = s ? s.split(",").map((x) => x.trim()).filter(Boolean) : [];
    else if (k.startsWith("o_")) obj[k.slice(2)] = s === "" ? null : s;
    else if (k.startsWith("j_")) {
      try { args[k.slice(2)] = JSON.parse(s); } catch { return { error: "Check what you entered." }; }
    }
  }
  if (Object.keys(obj).length) args.p = { ...(args.p as object | undefined), ...obj };
  const { data, error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: dbError(error, "Not saved. Try again; if it keeps failing, ask your Operations head.") };
  revalidatePath("/inventory", "layout");
  const go = str(f, "go").replace("{id}", typeof data === "number" ? String(data) : "");
  return { ok: str(f, "ok") || "Saved.", go: go.startsWith("/") && !go.includes("{id}") ? go : undefined };
}
