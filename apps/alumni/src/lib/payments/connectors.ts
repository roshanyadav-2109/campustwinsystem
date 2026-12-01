import "server-only";
import type { GatewayConnector } from "./types";
import { razorpay, signLink } from "./razorpay";

// The built-in test gateway: no money moves. The payer sees a page with "Pay"
// and "Cancel"; the result is recorded like a real payment but flagged test
// (no 80G receipt number is used, nothing reaches the ledger totals).
const testGateway: GatewayConnector = {
  id: "test",
  label: "Test gateway (no real money)",
  async checkout(order, ctx) {
    if (order.mode !== "test") return { ok: false, error: "The test gateway only works in test mode." };
    return { ok: true, redirectUrl: `/pay/test/${order.public_id}?r=${encodeURIComponent(ctx.returnPath)}&s=${signLink(order.public_id, ctx.returnPath)}` };
  },
};

export const CONNECTORS: Record<string, GatewayConnector> = { test: testGateway, razorpay };
export const GATEWAY_CHOICES = [
  { id: "razorpay", label: "Razorpay", modes: ["sandbox", "live"] as const },
  { id: "test", label: "Test gateway (no real money)", modes: ["test"] as const },
];
