/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePerm } from "@/lib/support";
import { AiAccount } from "@/components/console/ai-account";
import { ZoneHeader } from "@/components/console/table";
import { SECTION_FROM, SECTION_TITLE, viewOf, type OverviewSection } from "@/lib/overview-format";
import { OvCard, SectionBody, SectionSkeleton } from "@/components/overview/overview-parts";

export const metadata = { title: "Account overview" };

// Console (Eternity team): one account's overview, compact. Every product the account has (no link switch needed here;
// links on/off and failures are in the link health card). Counts and totals only (core.console_account_overview, 0601):
// one call per section, kept two minutes in this server copy.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kept = new Map<string, { at: number; value: any }>();

async function call(account: string, section: string): Promise<any> {
  const key = `${account}:${section}`;
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < 120_000) return hit.value;
  const { data, error } = await (createAdminClient() as any).schema("core").rpc("console_account_overview", { p_account: account, p_section: section });
  if (error || !data) return null;
  kept.set(key, { at: Date.now(), value: data });
  if (kept.size > 300) kept.delete(kept.keys().next().value as string);
  return data;
}

export default async function AccountOverviewPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requirePerm("accounts");
  const id = ((await searchParams).id ?? "").trim();
  if (!UUID.test(id)) redirect("/console/accounts");
  const { data: acc } = await (createAdminClient() as any).schema("core").from("institution_account").select("id, name").eq("id", id).maybeSingle();
  if (!acc) redirect("/console/accounts");
  const list = await call(id, "sections");
  const sections = (list?.sections ?? []) as OverviewSection[];
  return (
    <div>
      <ZoneHeader title={acc.name} sub="Account overview. Counts and totals from each product the account has." />
      <p className="mb-4 text-[13px]"><Link href="/console/accounts" className="text-[#0b57d0] hover:underline">All accounts</Link> <span className="text-[#a1a1aa]">/</span> <Link href="/console/links" className="text-[#0b57d0] hover:underline">Product links</Link></p>
      <div className="mb-4"><AiAccount account={id} /></div>
      {sections.length === 0 ? <p className="text-[13.5px] text-[#71717a]">No live products in this account.</p> : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {sections.map((s) => (
            <Suspense key={s} fallback={<SectionSkeleton />}>
              <Card account={id} section={s} />
            </Suspense>
          ))}
        </div>
      )}
    </div>
  );
}

async function Card({ account, section }: { account: string; section: OverviewSection }) {
  const res = await call(account, section);
  if (!res?.shown || !res.data) return null;
  const failing = section === "links" && (Number(res.data.failing) > 0 || Number(res.data.dead) > 0);
  return (
    <OvCard title={SECTION_TITLE[section]} from={SECTION_FROM[section]}
      right={failing ? <Link href="/console/links" className="font-medium text-[#0b57d0] hover:underline">Retry or discard</Link> : undefined}>
      <SectionBody view={viewOf(section, res.data)} compact />
    </OvCard>
  );
}
