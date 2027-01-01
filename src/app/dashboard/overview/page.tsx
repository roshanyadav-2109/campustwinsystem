import { attendanceMinimum } from "@/lib/data/attendance-minimum";
import { Suspense } from "react";
import { getSession } from "@/lib/session";
import { guardTab } from "@/lib/access";
import { overviewSection, overviewSections, seesOverview } from "@/lib/data/institution-overview";
import { MONEY_FIGURE, SECTION_FROM, SECTION_TITLE, viewOf, type Figure, type OverviewSection } from "@/lib/overview-format";
import type { Session } from "@/lib/session";
import { seesMoney } from "@/lib/money";
import { BarList, Card, PageHead } from "@/ui/parts";
import { Insight, InsightRow } from "@/ui/kit";
import { FactBlocks, None } from "@/components/student/record-list";
import { Section, Wait } from "@/components/lead/parts";

export const metadata = { title: "Institution overview" };

// Institution overview (LINK-E, 0600-0601) for management and the head: one part per Eternity product the institution
// has, shown only while a link between CampusTwin and that product is on. Counts and totals only. Each part is one
// database call that streams in on its own and is kept two minutes.
const FIN_HOST = `https://finance${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}`;

export default async function InstitutionOverviewPage() {
  const denied = await guardTab("/dashboard/overview");
  if (denied) return denied;
  const session = await getSession();
  if (!session || !seesOverview(session)) {
    return <><PageHead title="Institution overview" /><None>This page is for management and the head of the institution.</None></>;
  }
  const list = await overviewSections(session);
  const sections = (list?.sections ?? []).filter((s) => s !== "finance" || seesMoney(session));
  return (
    <div>
      <PageHead title="Institution overview" />
      {list?.wide && (list.campuses ?? 1) > 1 && <FactBlocks facts={[["Counts from", `All ${list.campuses} campuses`]]} />}
      {sections.length === 0 ? <None>Couldn&apos;t load that. Try again in a minute.</None>
        : sections.map((s) => <Suspense key={s} fallback={<Wait h={210} />}><Part session={session} section={s} /></Suspense>)}
    </div>
  );
}

// rows of at most four blocks, as even as they go: five are three and two
function rowsOf(all: Figure[]): Figure[][] {
  if (all.length <= 4) return [all];
  const n = Math.ceil(all.length / 4), size = Math.ceil(all.length / n);
  return Array.from({ length: n }, (_, i) => all.slice(i * size, (i + 1) * size));
}

async function Part({ session, section }: { session: Session; section: OverviewSection }) {
  const money = seesMoney(session);
  if (section === "finance" && !money) return null;
  const res = await overviewSection(session, section);
  if (!res) return <Section title={SECTION_TITLE[section]}><None>Couldn&apos;t load that. Try again in a minute.</None></Section>;
  if (!res.shown || !res.data) return null;
  const d = res.data as Record<string, unknown>;
  const full = viewOf(section, d, await attendanceMinimum()), view = money ? full : { ...full, figures: full.figures.filter((f) => !MONEY_FIGURE.test(f.label)) };
  const failing = section === "links" && Number(d.finance_failing ?? 0) > 0;
  const finDrafts = section === "finance" && Number(d.drafts ?? 0) > 0;
  const own = SECTION_FROM[section];
  return (
    <Section title={own === "CampusTwin" || own === SECTION_TITLE[section] ? SECTION_TITLE[section] : `${SECTION_TITLE[section]}, from ${own}`}
      right={money && (failing || finDrafts) && <a className="ct-btn ct-btn-28" href={`${FIN_HOST}/linked`}>{failing ? "Retry in Finance" : "Open Finance"}</a>}>
      {rowsOf(view.figures).map((row, i) => (
        <InsightRow key={i} className="mb-4!">
          {row.map((f) => <Insight key={f.label} title={f.label} figure={f.value} bad={f.tone === "warn" || f.tone === "bad"} word={f.tone === "ok" ? undefined : f.status}>{f.sub}</Insight>)}
        </InsightRow>
      ))}
      {view.meters && (
        <Card title={view.meters.title}><BarList label={view.meters.title} items={view.meters.rows.map((m) => ({ key: m.label, label: m.label, value: m.value, text: m.text }))} /></Card>
      )}
      {view.note && <p className="mt-3">{view.note}</p>}
    </Section>
  );
}
