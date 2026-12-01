import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { CONNECTORS } from "./connectors";
import { recordOutcome } from "./index";
import { checkLink } from "./razorpay";
import { payService, rpc } from "./service";
import type { GatewayOrder, WebhookOutcome } from "./types";

export const PUBLIC_ID = /^[a-f0-9]{24}$/;

export async function loadOrder(publicId: string): Promise<GatewayOrder | null> {
  if (!PUBLIC_ID.test(publicId)) return null;
  const { data } = await rpc<GatewayOrder[]>(payService(), "payment_for_gateway", { p_public_id: publicId });
  return data?.[0] ?? null;
}

/** Link made by us (checkout, return): path + signature must match. Returns the safe return path or null. */
export function linkOk(publicId: string, params: URLSearchParams): string | null {
  const r = params.get("r") ?? "", s = params.get("s") ?? "";
  return r && checkLink(publicId, r, s) ? r : null;
}

/** Record what the gateway proved and say where the payer stands: paid, pending or failed. Never throws. */
export async function settle(order: GatewayOrder, prove: () => Promise<WebhookOutcome>): Promise<"paid" | "pending" | "failed"> {
  if (order.status === "paid") return "paid";
  try {
    const o = await prove();
    if (o.kind === "paid") return (await recordOutcome(o)).ok ? "paid" : "pending";
    if (o.kind === "failed") { await recordOutcome(o); return "failed"; }
  } catch { /* the gateway or its notice could not be read: the webhook will settle it */ }
  return "pending";
}

export function back(request: NextRequest, ret: string, state: string, ref: string) {
  const to = new URL(ret + (ret.includes("?") ? "&" : "?") + `pay=${state}&ref=${ref}`, request.nextUrl.origin);
  return NextResponse.redirect(to, 303);
}

export async function returnFlow(request: NextRequest, publicId: string, extra: URLSearchParams) {
  const q = request.nextUrl.searchParams;
  const ret = linkOk(publicId, q);
  if (!ret) return new NextResponse("This link is not valid", { status: 400 });
  const order = await loadOrder(publicId);
  if (!order) return new NextResponse("Unknown payment", { status: 404 });
  const merged = new URLSearchParams(q);
  extra.forEach((v, k) => merged.set(k, v));
  const conn = CONNECTORS[order.provider];
  const state = await settle(order, async () => (conn?.verifyReturn ? conn.verifyReturn(order, merged) : { kind: "ignored" as const }));
  return back(request, ret, state, publicId);
}
