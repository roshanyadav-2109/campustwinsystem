"use server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { serviceClient } from "@/lib/service";
import { createOrder, razorpayOn } from "@/lib/razorpay";
import { friendly } from "@/lib/format";

// Starts an online payment for an open invoice. Does nothing while the switch is off.
export async function startOnlinePayment(invoiceId: number): Promise<{ error: string } | { orderId: string; key: string; amount: number; name: string; email: string | null }> {
  if (!razorpayOn()) return { error: "Online payment is not available yet. Pay by bank transfer or UPI and we will record it." };
  const ctx = await getCtx();
  if (!ctx.isOwner && !ctx.isHrHead) return { error: "Only the account owner or an HR Head can pay." };
  // read through the person's own session: row security shows only their organisation's invoices
  const { data: inv } = await loose(ctx.db).from("invoice").select("id, number, amount_paise, status").eq("org_id", ctx.org.id).eq("id", invoiceId).maybeSingle();
  if (!inv || inv.status !== "open") return { error: "This invoice cannot be paid online." };
  const order = await createOrder(Number(inv.amount_paise), inv.number, inv.id);
  if ("error" in order) return { error: friendly(order.error) };
  const { error } = await serviceClient("hr").from("invoice").update({ razorpay_order: order.id }).eq("id", inv.id).eq("status", "open");
  if (error) return { error: "Could not start the payment. Please try again." };
  return { orderId: order.id, key: process.env.RAZORPAY_KEY_ID!, amount: Number(inv.amount_paise), name: ctx.brand.name, email: ctx.email };
}
