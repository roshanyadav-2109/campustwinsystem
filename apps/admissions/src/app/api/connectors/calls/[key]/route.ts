import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";
import { readCallEvent } from "@/lib/telephony";

export const dynamic = "force-dynamic";
const KEY_RE = /^[0-9a-f]{36}$/;
const MAX = 64 * 1024;

// Call events from the institution's calling provider (1050): Exotel (status callback or passthru applet, GET or POST), Knowlarity,
// Ozonetel, MyOperator, Twilio Voice, or any system posting {from, to, direction, duration_sec, status, recording_url, ref}.
// The key in the address is the connector's own; the call goes on the enquiry's timeline (a new caller becomes an enquiry).
async function handle(req: NextRequest, key: string, body: Record<string, unknown>) {
  if (!KEY_RE.test(key)) return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
  for (const [k, v] of req.nextUrl.searchParams) if (!(k in body)) body[k] = v;
  const ev = readCallEvent(body);
  if (!ev) return NextResponse.json({ ok: true, ignored: true });
  const { data, error } = await serviceClient("adm").rpc("connector_call", { p_key: key, p: ev });
  if (error) {
    if (/Unknown or closed feed/.test(error.message)) return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
    if (/No caller number/.test(error.message)) return NextResponse.json({ error: "No caller number" }, { status: 422 });
    return NextResponse.json({ error: "could not save" }, { status: 500 });
  }
  return NextResponse.json(data ?? { ok: true }, { headers: { "cache-control": "no-store" } });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  return handle(req, (await params).key, {});
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key;
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const text = await req.text();
  if (text.length > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  let body: Record<string, unknown> = {};
  try { const j = JSON.parse(text); if (j && typeof j === "object" && !Array.isArray(j)) body = j; } catch { body = Object.fromEntries(new URLSearchParams(text)); }
  return handle(req, key, body);
}
