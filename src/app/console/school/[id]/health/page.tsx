/* eslint-disable @typescript-eslint/no-explicit-any */
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { consoleCanRead } from "@/lib/support";
import { csmHealth, PRODUCT_NAME } from "@/lib/csm";
import { createAdminClient } from "@/lib/supabase/admin";
import { ZoneHeader, Kpi, kpiStrip } from "@/components/console/table";
import { Section } from "@/components/console/ui";
import { SECTION_FROM, SECTION_TITLE, viewOf, type OverviewSection } from "@/lib/overview-format";
import { OvCard, SectionBody, SectionSkeleton } from "@/components/overview/overview-parts";

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");
const day = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) : "never");

// Account health (customer success, 0972): plan, products, usage and adoption, then every product's overview (read-only).
export default async function CsmHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const user = await consoleCanRead(id);
  if (!user) notFound();
  const h = await csmHealth(user.email, id);
  if (!h.ok || !h.usage) return <p className="text-[13.5px] text-cx-muted">{h.error ?? "Not available."}</p>;
  const u = h.usage as Record<string, number>;
  const { data: list } = await (createAdminClient() as any).schema("core").rpc("console_account_overview", { p_account: h.account_id, p_section: "sections" });
  const sections = ((list?.sections ?? []) as OverviewSection[]);
  return (
    <div className="space-y-4">
      <ZoneHeader title="Account health" sub={`${h.school?.plan ?? "No plan"} plan, ${h.school?.status ?? "active"}. Last sign-in by anyone: ${day(u.last_sign_in as unknown as string)}.`} />
      <div className={kpiStrip}>
        <Kpi label="Students" value={u.students ?? 0} sub={`${pct(u.students_signed_in, u.students)} have signed in, ${u.active_30d_students ?? 0} in 30 days`} />
        <Kpi label="Staff" value={u.staff ?? 0} sub={`${pct(u.staff_signed_in, u.staff)} have signed in, ${u.active_30d_staff ?? 0} in 30 days`} />
        <Kpi label="Parents" value={u.parents ?? 0} sub={`${(u.parents ?? 0) - (u.parents_signed_in ?? 0)} never signed in, ${u.active_30d_parents ?? 0} in 30 days`} />
        <Kpi label="Open tickets" value={h.tickets_open ?? 0} href={`/console/school/${id}/tickets`} />
      </div>
      <Section title="Products">
        {(h.products ?? []).length === 0 ? <p className="text-[13px] text-cx-muted">No product subscriptions on this account.</p> : (
          <ul className="flex flex-wrap gap-2">
            {(h.products ?? []).map((p) => (
              <li key={`${p.product}-${p.status}`} className="rounded-md border border-cx-line px-3 py-1.5 text-[13px] text-cx-text">
                {PRODUCT_NAME[p.product] ?? p.product} <span className="text-cx-muted">{p.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {sections.length > 0 && (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {sections.map((s) => (
            <Suspense key={s} fallback={<SectionSkeleton />}>
              <OverviewCard account={h.account_id!} section={s} />
            </Suspense>
          ))}
        </div>
      )}
    </div>
  );
}

async function OverviewCard({ account, section }: { account: string; section: OverviewSection }) {
  const { data: res } = await (createAdminClient() as any).schema("core").rpc("console_account_overview", { p_account: account, p_section: section });
  if (!res?.shown || !res.data) return null;
  return (
    <OvCard title={SECTION_TITLE[section]} from={SECTION_FROM[section]}>
      <SectionBody view={viewOf(section, res.data)} compact />
    </OvCard>
  );
}
