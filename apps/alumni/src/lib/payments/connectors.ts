import "server-only";
import type { GatewayConnector } from "./types";
import { razorpay, signLink } from "./razorpay";
import { payu } from "./payu";
import { cashfree } from "./cashfree";
import { paypal } from "./paypal";

// The built-in test gateway: no money moves. The payer sees a page with "Pay"
// and "Cancel"; the result is recorded like a real payment but flagged test
// (no receipt number is used, nothing reaches the ledger totals).
const testGateway: GatewayConnector = {
  id: "test",
  label: "Test gateway (no real money)",
  async checkout(order, ctx) {
    if (order.mode !== "test") return { ok: false, error: "The test gateway only works in test mode." };
    return { ok: true, redirectUrl: `/give/pay/test/${order.public_id}?r=${encodeURIComponent(ctx.returnPath)}&s=${signLink(order.public_id, ctx.returnPath)}` };
  },
};

export const CONNECTORS: Record<string, GatewayConnector> = { test: testGateway, razorpay, payu, cashfree, paypal };
