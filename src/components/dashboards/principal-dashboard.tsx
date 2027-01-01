// The principal's home (schools): what waits for a decision and what needs attention first, then how the school is doing in three
// figures, marks by class and health (counts only, 0260). Every figure opens its list.
import { attendanceMinimum } from "@/lib/data/attendance-minimum";
import { Suspense, cache } from "react";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { getSchoolOverview } from "@/lib/data/dashboard";
import { getMedicalSummary } from "@/lib/data/medical";
import { createClient } from "@/lib/supabase/server";
import { BarList, Btn, Columns } from "@/ui/parts";
import { onPhone } from "@/phone/on-phone";
import { PrincipalPhoneHome } from "@/phone/home/office";
import { Bar, FactsTable } from "@/ui/kit";
import { Figures, LeadHome, Lines, News, Plain, Row, Tile, Wait, Waiting, num, pct, type Line } from "@/components/lead/parts";

const D = "/dashboard";

// each read once per request; the school-wide numbers read the whole year, so what needs them streams in on its own
const overview = cache(async () => { const year = await getCurrentYear(); return year ? getSchoolOverview(year.id) : null; });
const openIncidents = cache(async () => {
  const supabase = await createClient();
  const { count } = await supabase.from("discipline_incident" as never).select("id", { count: "exact", head: true }).eq("status", "open");
  return count ?? 0;
});

export async function PrincipalDashboard({ session }: { session: Session }) {
  if (await onPhone()) return <PrincipalPhoneHome session={session} />;
  const { t } = await getT(session.school.edition);
  const school = !session.school.higherEd;
  return (
    <LeadHome name={session.fullName} actions={<>
      <Btn href={`${D}/progress`}>{t("dashboard.ctaNeedHelp")}</Btn>
      <Btn href={`${D}/attendance`}>{t("dashboard.ctaAttendanceToday")}</Btn>
      <Btn kind="primary" href={`${D}/announcements#new-notice`}>{t("dashboard.ctaPostNotice")}</Btn>
    </>}>
      <Row>
        <Tile title={t("todo.title")} size="c7"><Waiting session={session} /></Tile>
        <Tile title="Needs attention" size="c5"><Attention school={school} /></Tile>
      </Row>
      <Suspense fallback={<Wait />}><Numbers /></Suspense>
      <Suspense fallback={<Wait h={300} />}><ByClass /></Suspense>
      {school && <Suspense fallback={null}><Health /></Suspense>}
      <News />
    </LeadHome>
  );
}

export async function attentionLines(school: boolean): Promise<Line[]> {
  const [ov, incidents] = await Promise.all([overview(), school ? openIncidents() : 0]);
  return [
    { key: "help", label: "Students who need help", n: ov?.slippage, bad: true, href: `${D}/progress` },
    { key: "discipline", label: "Open discipline incidents", n: incidents, bad: true, href: `${D}/discipline` },
  ];
}
export async function Attention({ school }: { school: boolean }) {
  return <Lines none="You're all caught up" items={await attentionLines(school)} />;
}

/** view: how the figures are drawn; a phone has its own (src/phone/home/hero.tsx). */
export async function Numbers({ view: View = Figures }: { view?: typeof Figures }) {
  const [ov, min] = await Promise.all([overview(), attendanceMinimum()]);
  const att = ov?.attendancePct ?? null, avg = ov?.avg ?? null;
  return (
    <View items={[
      { title: "Students", value: ov ? num(ov.students) : "No figure yet", href: `${D}/students` },
      { title: "Attendance this year", value: pct(att) ?? "Not marked yet", bad: att != null && att < min, min, href: `${D}/attendance`, graph: att != null && <Bar pct={att} mark={min} bad={att < min} label={`Attendance ${pct(att)}`} /> },
      { title: "Average marks", value: pct(avg) ?? "No marks yet", href: `${D}/progress`, graph: avg != null && <Bar pct={avg} label={`Average marks ${pct(avg)}`} /> },
    ]} />
  );
}

async function ByClass() {
  const marks = ((await overview())?.classes ?? []).filter((c) => c.avg != null);
  if (!marks.length) return null;
  return (
    <Row>
      <Tile title="Average marks by class" href={`${D}/progress`}>
        <Columns label="Average marks by class" values height={200} format={(n) => `${Math.round(n)}%`} items={marks.map((c) => ({ key: String(c.id), label: c.name, value: c.avg as number, tip: `${c.name}: ${pct(c.avg)}` }))} />
      </Tile>
    </Row>
  );
}

// counts only, never a child's record
async function Health() {
  const m = await getMedicalSummary();
  if (!m) return null;
  return (
    <Row>
      <Tile title="Health">
        {!m.has_nurse && <Plain>No school nurse yet. Choose one in Settings, Teachers.</Plain>}
        <div className="grid gap-x-4 lg:grid-cols-2">
          <FactsTable facts={[["With a condition", `${num(m.with_conditions)}/${num(m.students)} children`], ["Visits this month", `${num(m.visits_month)}${m.sent_home_month ? `, ${num(m.sent_home_month)} sent home` : ""}`]]} />
          <FactsTable facts={[["Checked this year", `${num(m.checked_this_year)}/${num(m.students)}`], ["Vaccines due", `${num(m.vaccines_due)} in the next 30 days`]]} />
        </div>
      </Tile>
    </Row>
  );
}
