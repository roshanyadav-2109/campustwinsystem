import { NextResponse, type NextRequest } from "next/server";
import { drainAllowed, drainOutbox } from "@/lib/sender-run";

export const dynamic = "force-dynamic";

// The Worker's schedule (cf-worker.ts) sends the outbox through the institutions' providers. Only the Worker can call this (x-adm-drain).
export async function POST(req: NextRequest) {
  if (!drainAllowed(req.headers.get("x-adm-drain"))) return NextResponse.json({ error: "not allowed" }, { status: 403 });
  const r = await drainOutbox(6);
  return NextResponse.json(r, { headers: { "cache-control": "no-store" } });
}
