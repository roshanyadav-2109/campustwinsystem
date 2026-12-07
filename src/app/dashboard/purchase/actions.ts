"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// What a staff member does here: raise, send and cancel their own purchase request, and acknowledge what was issued to them. Every
// write goes through a database function (0850) that checks who may do it and keeps the rules. Approval, quotations, orders and the
// store are Eternity Operations (the same functions, called there).
type R = { ok: true; id?: number; message?: string } | { ok: false; error: string };
const ALLOWED = new Set(["pur_request_save", "pur_request_submit", "pur_request_cancel", "pur_issue_ack"]);
const clean = (e: { message: string }) =>
  e.message.length < 220 && !e.message.includes("violates") && !e.message.includes("function public.") ? e.message : "That could not be saved. Try again; if it keeps failing, ask your office (see Who to contact).";

/** Calls one purchase function with named arguments (a plain object); returns the new id when the function gives one. */
export async function purchaseCall(fn: string, args: Record<string, unknown>): Promise<R> {
  if (!ALLOWED.has(fn)) return { ok: false, error: "Unknown action." };
  if (!args || typeof args !== "object" || Array.isArray(args)) return { ok: false, error: "Check what you entered." };
  const session = await getSession();
  if (!session?.staffId) return { ok: false, error: "Only staff use the purchase request pages." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) return { ok: false, error: clean(error) };
  revalidatePath("/dashboard/purchase", "layout");
  return { ok: true, id: typeof data === "number" ? data : undefined };
}
