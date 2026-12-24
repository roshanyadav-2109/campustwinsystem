// The principal's home (schools): what waits for a decision and what needs attention first, then how the school is doing in three
// figures, marks by class, overdue fees by class (counts only, 0249) and health (counts only, 0260). Every figure opens its list.
import { Suspense, cache } from "react";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { getSchoolOverview } from "@/lib/data/dashboard";
import { getMedicalSummary } from "@/lib/data/medical";
import { createClient } from "@/lib/supabase/server";
import { BarList, Btn, Columns } from "@/ui/parts";
import { Bar, FactsTable } from "@/ui/kit";
import { Figures, LeadHome, Lines, News, Plain, Row, Tile, Wait, Waiting, num, pct } from "@/components/lead/parts";

const D = "/dashboard";

// each read once per request; the school-wide numbers read the whole year, so what needs them streams in on its own
const overview = cache(async () => { const year = await getCurrentYear(); return year ? getSchoolOverview(year.id) : null; });
const watch = cache(async () => {
  const supabase = await createClient();
  const [{ data: dues }, { count }] = await Promise.all([
    supabase.rpc("fee_defaulter_counts" as never),
    supabase.from("discipline_incident" as never).select("id", { count: "exact", head: true }).eq("status", "open"),
  ]);
  const rows = ((dues ?? []) as unknown as { class_name: string; students: number }[]).map((r) => ({ name: r.class_name, n: Number(r.students) })).filter((r) => r.n > 0);
  return { rows, total: rows.reduce((a, r) => a + r.n, 0), incidents: count ?? 0 };
});

export async function PrincipalDashboard({ session }: { session: Session }) {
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
      <Suspense fallback={<Wait h={300} />}><ByClass school={school} /></Suspense>
      {school && <Suspense fallback={null}><Health /></Suspense>}
      <News />
    </LeadHome>
  );
}

async function Attention({ school }: { school: boolean }) {
  const [ov, w] = await Promise.all([overview(), school ? watch() : null]);
  return (
    <Lines none="Nothing needs attention" items={[
      { key: "help", label: "Students who need help", n: ov?.slippage, bad: true, href: `${D}/progress` },
      { key: "dues", label: "Students with overdue fees", n: w?.total, bad: true },
      { key: "discipline", label: "Open discipline incidents", n: w?.incidents, bad: true, href: `${D}/discipline` },
    ]} />
  );
}

async function Numbers() {
  const ov = await overview();
  const att = ov?.attendancePct ?? null, avg = ov?.avg ?? null;
  return (
    <Figures items={[
      { title: "Students", value: ov ? num(ov.students) : "No figure yet", href: `${D}/students` },
      { title: "Attendance this year", value: pct(att) ?? "Not marked yet", bad: att != null && att < 75, href: `${D}/attendance`, graph: att != null && <Bar pct={att} mark={75} bad={att < 75} label={`Attendance ${pct(att)}`} /> },
      { title: "Average marks", value: pct(avg) ?? "No marks yet", href: `${D}/progress`, graph: avg != null && <Bar pct={avg} label={`Average marks ${pct(avg)}`} /> },
    ]} />
  );
}

async function ByClass({ school }: { school: boolean }) {
  const [ov, w] = await Promise.all([overview(), school ? watch() : null]);
  const marks = (ov?.classes ?? []).filter((c) => c.avg != null), order = (ov?.classes ?? []).map((c) => c.name), at = (n: string) => (order.indexOf(n) < 0 ? 99 : order.indexOf(n)), dues = [...(w?.rows ?? [])].sort((a, b) => at(a.name) - at(b.name));
  if (!marks.length && !dues.length) return null;
  const both = marks.length > 0 && dues.length > 0;
  return (
    <Row>
      {marks.length > 0 && <Tile title="Average marks by class" href={`${D}/progress`} size={both ? "c7" : ""}>
        <Columns label="Average marks by class" values height={200} format={(n) => `${Math.round(n)}%`} items={marks.map((c) => ({ key: String(c.id), label: c.name, value: c.avg as number, tip: `${c.name}: ${pct(c.avg)}` }))} />
      </Tile>}
      {dues.length > 0 && <Tile title="Overdue fees by class" size={both ? "c5" : ""}>
        <BarList label="Students with overdue fees by class" items={dues.map((r) => ({ key: r.name, label: `Class ${r.name}`, value: r.n }))} />
      </Tile>}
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
        {!m.has_nurse && <Plain>No school nurse is chosen yet. Choose one in Settings, Teachers.</Plain>}
        <div className="grid gap-x-4 lg:grid-cols-2">
          <FactsTable facts={[["With a condition", `${num(m.with_conditions)} of ${num(m.students)} children`], ["Visits this month", `${num(m.visits_month)}${m.sent_home_month ? `, ${num(m.sent_home_month)} sent home` : ""}`]]} />
          <FactsTable facts={[["Checked this year", `${num(m.checked_this_year)} of ${num(m.students)}`], ["Vaccines due", `${num(m.vaccines_due)} in the next 30 days`]]} />
        </div>
      </Tile>
    </Row>
  );
}
