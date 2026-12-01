import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

// Webhook relay (review 1, M6). plc.webhook_dispatch no longer posts to institutions' addresses from the database host; it posts
// here with a shared secret (vault: plc_webhook_relay_url = https://<host>/api/webhooks/relay, plc_webhook_relay_secret = the
// same value as PLC_WEBHOOK_RELAY_SECRET in this Worker). The Worker sends the signed body on: it runs on Cloudflare's network,
// which cannot reach private or metadata addresses, and redirects are not followed. The answer's status is passed back so the
// delivery log shows it. Nothing here is signed by us: the body and signature headers come ready-made from the database.
const noStore = { "Cache-Control": "no-store" };
const HOST_OK = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const BAD_HOST = /(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)/;
const PASS = ["content-type", "user-agent", "x-eternity-event", "x-eternity-delivery", "x-eternity-timestamp", "x-eternity-signature"];

function same(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(req: Request) {
  const secret = process.env.PLC_WEBHOOK_RELAY_SECRET ?? "";
  const given = req.headers.get("x-relay-secret") ?? "";
  if (secret.length < 32 || !same(given, secret)) return new NextResponse("Not found", { status: 404, headers: noStore });
  let job: { url?: unknown; body?: unknown; headers?: unknown };
  try { job = await req.json(); } catch { return new NextResponse("Bad request", { status: 400, headers: noStore }); }
  if (typeof job.url !== "string" || typeof job.body !== "string" || job.body.length > 200_000) return new NextResponse("Bad request", { status: 400, headers: noStore });
  let u: URL;
  try { u = new URL(job.url); } catch { return new NextResponse("Bad request", { status: 400, headers: noStore }); }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password || !HOST_OK.test(host) || /^[0-9.]+$/.test(host) || BAD_HOST.test(host)) {
    return new NextResponse("Address not allowed", { status: 422, headers: noStore });
  }
  const h = new Headers();
  const given_h = (job.headers && typeof job.headers === "object" ? job.headers : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(given_h)) if (PASS.includes(k.toLowerCase()) && typeof v === "string" && v.length <= 500) h.set(k, v);
  try {
    const r = await fetch(u.toString(), { method: "POST", headers: h, body: job.body, redirect: "manual", signal: AbortSignal.timeout(8000) });
    return new NextResponse(null, { status: r.status >= 200 && r.status < 600 ? r.status : 502, headers: noStore });
  } catch {
    return new NextResponse("No answer", { status: 504, headers: noStore });
  }
}
