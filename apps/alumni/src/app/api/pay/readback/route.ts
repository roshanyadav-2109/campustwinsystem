import { timingSafeEqual } from "node:crypto";
import { CONNECTORS } from "@/lib/payments/connectors";
import { recordOutcome } from "@/lib/payments/index";
import { loadOrder } from "@/lib/payments/return";
import { payService, rpc } from "@/lib/payments/service";

// Periodic read-back for gateways that send no webhook (PayPal): recent paid orders are read from the gateway and any refund
// found there is recorded (idempotent by the gateway's refund id). Call it every few hours with
// "Authorization: Bearer <ALUMNI_SWEEP_SECRET>" from a Worker cron trigger or an uptime pinger. Only counts are returned.
export const dynamic = "force-dynamic";

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function run(req: Request) {
  const secret = process.env.ALUMNI_SWEEP_SECRET ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (secret.length < 16 || !same(got, secret)) return new Response("Not found", { status: 404 });
  const { data: ids } = await rpc<string[]>(payService(), "paypal_readback_due", { p_limit: 50 });
  let checked = 0, refunds = 0;
  for (const id of ids ?? []) {
    const order = await loadOrder(id);
    const conn = order ? CONNECTORS[order.provider] : undefined;
    if (!order || !conn?.readback) continue;
    checked++;
    try {
      for (const o of await conn.readback(order)) if ((await recordOutcome(o)).ok) refunds++;
    } catch { /* one order failing never stops the rest */ }
  }
  return Response.json({ ok: true, checked, refunds });
}
export const GET = run;
export const POST = run;
