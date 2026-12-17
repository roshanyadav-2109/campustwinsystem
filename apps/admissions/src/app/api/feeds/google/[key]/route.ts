import { NextResponse, type NextRequest } from "next/server";
import { KEY_RE, MAX, answer, flattenAnswers, ingest } from "@/lib/ad-feeds";

export const dynamic = "force-dynamic";

// Google Ads lead form webhook (1051). In the lead form: Webhook URL = this address, Key = the feed's secret (header "google-key").
type Col = { column_id?: string; column_name?: string; string_value?: string };
const COLUMN: Record<string, string> = {
  FULL_NAME: "full_name", FIRST_NAME: "first_name", LAST_NAME: "last_name", EMAIL: "email", WORK_EMAIL: "email", PHONE_NUMBER: "phone", WORK_PHONE: "phone",
  CITY: "city", REGION: "state", POSTAL_CODE: "postal_code", COUNTRY: "country",
};

export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key;
  if (!KEY_RE.test(key)) return NextResponse.json({ error: "Unknown feed" }, { status: 401 });
  const raw = await req.text();
  if (raw.length > MAX) return NextResponse.json({ error: "body too large" }, { status: 413 });
  let b: { lead_id?: string; user_column_data?: Col[]; campaign_id?: number | string; adgroup_id?: number | string; creative_id?: number | string; form_id?: number | string; gcl_id?: string; google_key?: string; is_test?: boolean };
  try { b = JSON.parse(raw); } catch { return NextResponse.json({ error: "body must be JSON" }, { status: 400 }); }
  const pairs: [string, string][] = (b.user_column_data ?? []).map((c) => [COLUMN[c.column_id ?? ""] ?? c.column_name ?? c.column_id ?? "", String(c.string_value ?? "")]);
  const out: Record<string, unknown> = { ...flattenAnswers(pairs), external_id: b.lead_id, utm_medium: "cpc", platform: "google",
    campaign_id: b.campaign_id != null ? String(b.campaign_id) : undefined, adset_id: b.adgroup_id != null ? String(b.adgroup_id) : undefined,
    ad_id: b.creative_id != null ? String(b.creative_id) : undefined, form_id: b.form_id != null ? String(b.form_id) : undefined, gclid: b.gcl_id, is_test: !!b.is_test };
  const r = await ingest(key, JSON.parse(JSON.stringify(out)), { "google-key": String(b.google_key ?? "").slice(0, 200) });
  return answer(r.error, r.data ?? {});
}
