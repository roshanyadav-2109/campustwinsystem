// The office's home at a college or university: records and certificates. Marks belong to the exam section and staff to HR, so
// neither has a figure here. lead: the parts of a position held (registrar and others), after the day's work.
import { Suspense } from "react";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { getOfficeStats } from "@/lib/data/dashboard";
import { getFleetSummary } from "@/lib/data/transport";
import { transportOn } from "@/lib/transport-on";
import { onPhone } from "@/phone/on-phone";
import { OfficePhoneHome } from "@/phone/home/office";
import { Btn } from "@/ui/parts";
import { Figures, LeadHome, News, Row, Tile, Wait, Waiting, num } from "@/components/lead/parts";

const D = "/dashboard";

export async function OfficeDashboard({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  if (await onPhone()) return <OfficePhoneHome session={session} extra={lead} />;
  const { t } = await getT(session.school.edition);
  return (
    <LeadHome name={session.fullName} actions={<>
      <Btn href={`${D}/announcements#new-notice`}>{t("dashboard.ctaPostNotice")}</Btn>
      <Btn kind="primary" href={`${D}/students`}>Student records</Btn>
    </>}>
      <Row><Tile title={t("todo.title")}><Waiting session={session} /></Tile></Row>
      {lead}
      <Suspense fallback={<Wait />}><Numbers /></Suspense>
      <Suspense fallback={null}><Buses /></Suspense>
      <News />
    </LeadHome>
  );
}

export async function Numbers({ view: View = Figures }: { view?: typeof Figures }) {
  const { t } = await getT();
  const year = await getCurrentYear();
  const s = year ? await getOfficeStats(year.id) : null;
  if (!s) return null;
  return (
    <View items={[
      { title: t("common.students"), value: num(s.students), href: `${D}/students` },
      { title: t("nav.allotments"), value: num(s.allotments), href: `${D}/allotments` },
      { title: t("marks.released"), value: num(s.released), word: s.draft > 0 ? `${num(s.draft)} ${t("marks.draft").toLowerCase()}` : undefined },
    ]} />
  );
}

// buses on the road now; hidden until the institution has buses
async function Buses() {
  if (!(await transportOn())) return null;
  const f = await getFleetSummary();
  if (!f.buses) return null;
  const { t } = await getT();
  const href = `${D}/transport`;
  return (
    <Figures title={t("transport.title")} items={[
      { title: t("transport.busesRunning"), value: num(f.running), word: `${t("transport.of")} ${f.buses}`, href },
      { title: t("transport.totalRiders"), value: num(f.riders), href },
      { title: t("transport.staleBuses"), value: num(f.stale), bad: f.stale > 0, href },
    ]} />
  );
}
