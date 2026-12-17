import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";
import { readNotices } from "@/lib/delivery";

export const dynamic = "force-dynamic";
const KEY_RE = /^[0-9a-f]{36}$/;
const MAX = 256 * 1024;

// Delivery notices and STOP replies from the institution's provider (1049). The key in the address is the connector's own (Settings,
// Connectors, "Delivery address"); the database ignores references that are not this connector's messages.
// GET answers the WhatsApp Cloud API's subscription check (hub.verify_token must be the same key).
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key;
  const u = req.nextUrl.searchParams;
  if (KEY_RE.test(key) && u.get("hub.mode") === "subscribe" && u.get("hub.verify_token") === key) {
    return new NextResponse((u.get("hub.challenge") ?? "").replace(/[^0-9A-Za-z_-]/g, "").slice(0, 200), { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new NextResponse("Not found", { status: 404 });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key;
  if (!KEY_RE.test(key)) return NextResponse.json({ error: "Unknown connector" }, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const text = await req.text();
  if (text.length > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const ct = req.headers.get("content-type") ?? "";
  let body: unknown = null; let form: URLSearchParams | null = null;
  if (ct.includes("application/x-www-form-urlencoded")) form = new URLSearchParams(text);
  else { try { body = JSON.parse(text); } catch { form = new URLSearchParams(text); } }
  for (const [k, v] of req.nextUrl.searchParams) { if (!form) form = new URLSearchParams(); if (!form.has(k)) form.set(k, v); }
  const notices = readNotices(body, form);
  if (!notices.length) return NextResponse.json({ ok: true, updated: 0 });
  const { data, error } = await serviceClient("adm").rpc("sender_status", { p_key: key, p: notices });
  if (error) return NextResponse.json({ error: /Unknown connector/.test(error.message) ? "Unknown connector" : "could not save" }, { status: /Unknown connector/.test(error.message) ? 401 : 500 });
  return NextResponse.json(data ?? { ok: true }, { headers: { "cache-control": "no-store" } });
}
