import { NextResponse, type NextRequest } from "next/server";
import { serviceClient } from "@/lib/service";

// Lead feeds (Google / Meta lead forms through a connector, aggregators, landing-page builders): POST JSON with the source's secret key
// in the x-source-key header. adm.webhook_lead (1041) checks the key, the plan and consent, catches repeats and assigns a counsellor.
// The edge form limit counts posts per address (src/core/edge-limits.ts); the database refuses unknown keys, and the body is capped.
export async function POST(req: NextRequest) {
  const key = (req.headers.get("x-source-key") ?? "").trim();
  if (!/^[0-9a-f]{20,64}$/.test(key)) return NextResponse.json({ error: "x-source-key header missing or malformed" }, { status: 401 });
  const text = await req.text();
  if (text.length > 8000) return NextResponse.json({ error: "body too large" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "body must be JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "body must be a JSON object" }, { status: 400 });
  const { data, error } = await serviceClient("adm").rpc("webhook_lead", { p_key: key, p: body });
  if (error) {
    const m = error.message;
    const known = /Unknown or closed source|consent|Enter|valid|Unknown programme/.test(m);
    return NextResponse.json({ error: known ? m : "could not save the lead" }, { status: /Unknown or closed source/.test(m) ? 401 : known ? 422 : 500 });
  }
  return NextResponse.json(data, { status: 201, headers: { "cache-control": "no-store" } });
}
