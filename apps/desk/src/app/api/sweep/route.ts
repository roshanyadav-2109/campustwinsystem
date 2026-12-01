import { timingSafeEqual } from "node:crypto";
import { serviceClient } from "@/lib/service";

// Secret-guarded trigger for the service-level sweeper (late requests, escalation, case deadlines).
// The database already runs desk.sweep() every 5 minutes through pg_cron; this route lets a Worker cron trigger or an
// uptime pinger run it too, and is harmless if both run (the sweep takes a lock and each rule fires once per request).
// Send the secret as "Authorization: Bearer <DESK_SWEEP_SECRET>". Nothing is returned except counts.
export const dynamic = "force-dynamic";

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function run(req: Request) {
  const secret = process.env.DESK_SWEEP_SECRET ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (secret.length < 16 || !same(got, secret)) return new Response("Not found", { status: 404 });
  const { data, error } = await serviceClient("desk").rpc("sweep");
  if (error) return Response.json({ ok: false }, { status: 500 });
  return Response.json({ ok: true, ...(data as object) });
}
export const GET = run;
export const POST = run;
