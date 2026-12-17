import { NextResponse, type NextRequest } from "next/server";
import { KEY_RE, MAX, answer, feedError, feedKeys, flattenAnswers, hmacHex, ingest, same } from "@/lib/ad-feeds";

export const dynamic = "force-dynamic";

// Meta Lead Ads (1051). In the Meta app: Webhooks, Page, field "leadgen"; callback URL = this address, verify token = the key at its end.
// The page must be subscribed to the app (Graph API: POST /<page-id>/subscribed_apps?subscribed_fields=leadgen).
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key, u = req.nextUrl.searchParams;
  if (KEY_RE.test(key) && u.get("hub.mode") === "subscribe" && u.get("hub.verify_token") === key) {
    return new NextResponse((u.get("hub.challenge") ?? "").replace(/[^0-9A-Za-z_-]/g, "").slice(0, 200), { headers: { "content-type": "text/plain" } });
  }
  return new NextResponse("Not found", { status: 404 });
}

type MetaLead = { field_data?: { name: string; values?: string[] }[]; error?: { message?: string }; [k: string]: unknown };
type Change = { field?: string; value?: { leadgen_id?: string; page_id?: string; form_id?: string; ad_id?: string; adgroup_id?: string } };

export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key;
  if (!KEY_RE.test(key)) return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const fk = await feedKeys(key);
  if (!fk || fk.kind !== "meta_ads") return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
  if (fk.secret.app_secret) {
    const sig = (req.headers.get("x-hub-signature-256") ?? "").replace(/^sha256=/, "");
    if (!sig || !same(hmacHex(fk.secret.app_secret, raw), sig)) return NextResponse.json({ error: "Wrong secret" }, { status: 401 });
  }
  let body: { entry?: { changes?: Change[] }[] };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "body must be JSON" }, { status: 400 }); }
  const forms = (fk.config.form_ids ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  let n = 0;
  for (const e of body.entry ?? []) for (const ch of e.changes ?? []) {
    const v = ch.value;
    if (ch.field !== "leadgen" || !v?.leadgen_id || !/^\d{5,30}$/.test(v.leadgen_id)) continue;
    if (fk.config.page_id && v.page_id && v.page_id !== fk.config.page_id) continue;
    if (forms.length && v.form_id && !forms.includes(v.form_id)) continue;
    if (!fk.secret.page_token) { await feedError(key, "No page access token saved: add it in Set-up, Lead feeds", v.leadgen_id); continue; }
    let lead: MetaLead | null = null;
    try {
      const fields = "id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,is_organic";
      const res = await fetch(`https://graph.facebook.com/v21.0/${v.leadgen_id}?fields=${fields}&access_token=${encodeURIComponent(fk.secret.page_token)}`, { signal: AbortSignal.timeout(10000), redirect: "manual" });
      const j = (await res.json().catch(() => null)) as MetaLead | null;
      if (!res.ok || !j) { await feedError(key, `Meta ${res.status}: ${j?.error?.message ?? "could not read the lead"}`, v.leadgen_id); continue; }
      lead = j;
    } catch { await feedError(key, "Meta could not be reached", v.leadgen_id); continue; }
    if (!lead) continue;
    const answers = flattenAnswers((lead.field_data ?? []).map((f) => [f.name, (f.values ?? []).join(", ")] as [string, string]));
    const out: Record<string, unknown> = { ...answers, external_id: v.leadgen_id, leadgen_id: v.leadgen_id };
    for (const k of ["ad_id", "ad_name", "adset_id", "adset_name", "campaign_id", "campaign_name", "form_id", "platform"]) if (lead[k] != null) out[k] = String(lead[k]).slice(0, 120);
    if (!out.adset_id && v.adgroup_id) out.adset_id = v.adgroup_id;
    const r = await ingest(key, out);
    if (r.error && /switched off|Unknown feed/.test(r.error)) return answer(r.error, null);
    n++;
  }
  return NextResponse.json({ ok: true, leads: n });
}
