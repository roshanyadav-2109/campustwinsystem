import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";

// Shared by the two public push routes (/api/feeds/<key>, /api/calls/<key>). The key in the address decides the feed; the database checks
// the key, the optional secret header, the plan and the payload. The body is capped at 64 KB and must be one JSON object. Only headers that
// can carry a secret are passed on (never cookies). Errors the sender caused get 4xx; anything else is 500 so the sender tries again.
const HEADER_RE = /token|key|secret|signature|auth/i;
const MAX = 64 * 1024;

export async function handlePush(req: NextRequest, keyParam: string, fn: "feed_ingest" | "call_event") {
  const key = keyParam.trim();
  if (!/^[0-9a-f]{20,64}$/.test(key)) return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const text = await req.text();
  if (text.length > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "body must be JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "body must be a JSON object" }, { status: 400 });
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => { const n = k.toLowerCase(); if (n !== "cookie" && HEADER_RE.test(n)) headers[n] = v.slice(0, 500); });
  const db = serviceClient("adm");
  const { data, error } = fn === "feed_ingest"
    ? await db.rpc("feed_ingest", { p_key: key, p_headers: headers, p_body: body })
    : await db.rpc("call_event", { p_key: key, p: body });
  if (error) {
    const m = error.message;
    if (/Unknown feed|Unknown or closed feed|Wrong secret/.test(m)) return NextResponse.json({ error: /Wrong secret/.test(m) ? "Wrong secret" : "Unknown feed" }, { status: 401 });
    if (/switched off/.test(m)) return NextResponse.json({ error: "This feed is switched off" }, { status: 403 });
    if (/Send one JSON object|No caller number/.test(m)) return NextResponse.json({ error: m }, { status: 422 });
    return NextResponse.json({ error: "could not save" }, { status: 500 });
  }
  return NextResponse.json(data, { status: 200, headers: { "cache-control": "no-store" } });
}
