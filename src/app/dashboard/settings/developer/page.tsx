import { headers } from "next/headers";
import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { getSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { currentPerson } from "@/lib/auth/second-step";
import { Developer, type KeyRow, type HookRow, type DeliveryRow } from "./developer";

// Settings, API and webhooks: keys for an ERP, BI or government-reporting tool to read CampusTwin, and signed webhooks that
// tell another system when a student is admitted, attendance is marked, results are released or a fee is paid.
export default async function DeveloperPage() {
  const denied = await guardTab("/dashboard/settings/developer");
  if (denied) return denied;
  const s = (await getSession())!;
  const may = s.isHead || s.erpCoordinator;
  const host = (await headers()).get("host") ?? "campustwin.org";
  const site = `${/^localhost/.test(host) ? "http" : "https"}://${host}`;
  if (!may) return <p className="text-[14px] text-ink-500">Only the head of the institution or the ERP coordinator can manage API keys and webhooks.</p>;
  const supabase = await createClient();
  const [keys, use, hooks, dels] = await Promise.all([
    supabase.from("ct_api_key" as never).select("id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, rate_limit, created_at").order("id", { ascending: false }).limit(50),
    supabase.from("ct_api_key_use" as never).select("key_id, last_used_at, total"),
    supabase.from("ct_webhook_endpoint" as never).select("id, url, description, events, secret_hint, active, fail_streak, disabled_reason, created_at").order("id"),
    supabase.from("ct_webhook_delivery" as never).select("id, endpoint_id, event, status, attempts, http_status, last_error, created_at, delivered_at").order("id", { ascending: false }).limit(40),
  ]);
  const used = new Map(((use.data ?? []) as unknown as { key_id: number; last_used_at: string | null; total: number }[]).map((u) => [u.key_id, u]));
  const keyRows = ((keys.data ?? []) as unknown as Omit<KeyRow, "last_used_at" | "total">[]).map((k) => ({ ...k, last_used_at: used.get(k.id)?.last_used_at ?? null, total: used.get(k.id)?.total ?? 0 }));
  const sso = process.env.CT_SAML_SSO === "1" && s.school.higherEd;
  return (
    <div className="space-y-5">
      <PageHeader title="API and webhooks" description="Let another system read CampusTwin, or be told when something happens. Read-only: no dates of birth, contact details, ID numbers, health or discipline records, and no bank or card data ever leave through it."
        actions={<span className="flex gap-4">{sso && <Link href="/dashboard/settings/developer/sso" className="text-[13px] font-medium text-gold-700">Single sign-on</Link>}<a href="/api/v1/openapi.json" className="text-[13px] font-medium text-gold-700">API description</a></span>} />
      <Developer site={site} demo={!!(await currentPerson())?.email.toLowerCase().endsWith("kv.demo")} keys={keyRows} hooks={(hooks.data ?? []) as unknown as HookRow[]} deliveries={(dels.data ?? []) as unknown as DeliveryRow[]} />
    </div>
  );
}
