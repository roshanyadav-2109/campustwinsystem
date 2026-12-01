import { headers } from "next/headers";
import Link from "@/components/ui/hover-link";
import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { getMerittoSetup } from "./actions";
import { MerittoSettings, type LogRow } from "@/components/settings/meritto-settings";

// Settings, Meritto: connect Meritto (formerly NoPaperForms) so only confirmed students arrive in admissions.
export default async function MerittoSettingsPage() {
  const denied = await guardTab("/dashboard/settings/meritto");
  if (denied) return denied;
  const supabase = await createClient();
  const [setup, logs] = await Promise.all([
    getMerittoSetup(),
    supabase.from("meritto_log" as never).select("id, received_at, event, external_id, outcome, detail, payload").order("id", { ascending: false }).limit(100),
  ]);
  const host = (await headers()).get("host") ?? "";
  return (
    <div className="space-y-5">
      <PageHeader title="Meritto" description="Students confirmed in Meritto arrive here for the office to review. Leads and unconfirmed applications are never imported."
        actions={<Link href="/dashboard/admissions/meritto" className="text-[13px] font-medium text-gold-700">Review queue</Link>} />
      {setup ? <MerittoSettings setup={setup} site={`https://${host}`} logs={(logs.data ?? []) as unknown as LogRow[]} />
        : <p className="text-[14px] text-ink-500">Only the head, the ERP coordinator or the office can set up Meritto.</p>}
    </div>
  );
}
