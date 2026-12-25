import { createHmac, timingSafeEqual } from "node:crypto";
import { finService } from "@/lib/bank/service";
import { sweepStep, type SweepGateway } from "@/lib/gateway-sweep";

// The nightly safety sweep (1077): records any payment of the last days that no notice brought. Called only by this Worker's own
// schedule (cf-worker.ts) with a key made from the service key. Each call reads a few pages and saves where it got to; the
// schedule calls again and again through the night.
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return new Response("Not set up", { status: 503 });
  const want = Buffer.from(createHmac("sha256", key).update("eternity-finance:gateway-sweep").digest("hex"));
  const given = Buffer.from(request.headers.get("x-sweep-key") ?? "");
  if (want.length !== given.length || !timingSafeEqual(want, given)) return new Response("Forbidden", { status: 403 });
  const db = finService();
  const started = Date.now();
  let steps = 0, imported = 0;
  while (steps < 3 && Date.now() - started < 20_000) {
    const { data, error } = await db.rpc("gateway_sweep_next");
    if (error) return Response.json({ error: "could not read the gateways" }, { status: 500 });
    const g = ((data ?? []) as SweepGateway[])[0];
    if (!g) break;
    imported += (await sweepStep(g)).imported;
    steps++;
    if (g.provider === "cashfree") break;        // one of its pages is already many calls
  }
  return Response.json({ steps, imported });
}
