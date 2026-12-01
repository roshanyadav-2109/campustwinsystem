import { Suspense } from "react";
import { getSession } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty";
import { overviewSection, overviewSections, seesOverview } from "@/lib/data/institution-overview";
import { SECTION_FROM, SECTION_TITLE, viewOf, type OverviewSection } from "@/lib/overview-format";
import { OvCard, SectionBody, SectionSkeleton } from "@/components/overview/overview-parts";
import type { Session } from "@/lib/session";

export const metadata = { title: "Institution overview" };

// Institution overview (LINK-E, 0600-0601) for management and the head: one card per Eternity product the institution
// has, shown only while a link between CampusTwin and that product is on. Counts and totals only. Each card is one
// database call that streams in on its own and is kept two minutes.
const FIN_HOST = `https://finance.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}`;

export default async function InstitutionOverviewPage() {
  const denied = await guardTab("/dashboard/overview");
  if (denied) return denied;
  const session = await getSession();
  if (!session || !seesOverview(session)) {
    return <EmptyState art="no-results" title="You don't have access to this page" hint="The institution overview is for management and the head of the institution." />;
  }
  const list = await overviewSections(session);
  const sections = list?.sections ?? [];
  return (
    <div className="space-y-5">
      <PageHeader title="Institution overview"
        description={`Numbers from each product your institution uses, ${list?.wide && (list?.campuses ?? 1) > 1 ? `all ${list?.campuses} campuses` : session.school.name}. Counts and totals only, refreshed every two minutes.`} />
      {sections.length === 0 ? (
        <p className="text-[14px] text-[#71717a]">The overview could not be loaded. Try again in a minute.</p>
      ) : sections.map((s) => (
        <Suspense key={s} fallback={<SectionSkeleton />}>
          <SectionCard session={session} section={s} />
        </Suspense>
      ))}
    </div>
  );
}

async function SectionCard({ session, section }: { session: Session; section: OverviewSection }) {
  const res = await overviewSection(session, section);
  if (!res) return <OvCard title={SECTION_TITLE[section]}><p className="text-[13px] text-[#71717a]">This part could not be loaded. Try again in a minute.</p></OvCard>;
  if (!res.shown || !res.data) return null;
  const d = res.data as Record<string, unknown>;
  const view = viewOf(section, d);
  const failing = section === "links" && Number(d.finance_failing ?? 0) > 0;
  const finDrafts = section === "finance" && Number(d.drafts ?? 0) > 0;
  const right = failing || finDrafts
    ? <a href={`${FIN_HOST}/linked`} className="font-medium text-[#0b57d0] hover:underline">{failing ? "Retry in Finance" : "Open Finance"}</a>
    : undefined;
  return (
    <OvCard title={SECTION_TITLE[section]} from={SECTION_FROM[section]} right={right}>
      <SectionBody view={view} />
    </OvCard>
  );
}
