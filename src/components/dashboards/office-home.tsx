// The school office's home: what waits today and the front office first, then four figures of the day, then attendance, fees and
// students as graphs. Each figure opens its list.
import { Suspense, cache } from "react";
import { getCurrentYear, type Session } from "@/lib/session";
import { financeHref, staffIn } from "@/lib/product-redirect";
import { getT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { getOfficeStats } from "@/lib/data/dashboard";
import { getFleetSummary } from "@/lib/data/transport";
import { transportOn } from "@/lib/transport-on";
import { AreaTrend, BarList, Btn, Columns, Delta, Donut, fmtPct } from "@/ui/parts";
import { Bar } from "@/ui/kit";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
import { PeriodMenu } from "@/ui/period-menu";
import { readPeriod } from "@/lib/period-server";
import { isOneDay } from "@/lib/periods";
type Span = Awaited<ReturnType<typeof readPeriod>>;
import { getAttendanceOverview } from "@/lib/data/attendance";
import { StudentsDrill } from "@/components/dashboards/students-drill";
import { getAttendanceDaily, getClassGender, getSectionGender, getFeeYear, dayLabel } from "@/lib/data/charts";
import { todayIST } from "@/components/fees/shared";
import { Figures, LeadHome, Lines, News, Row, Tile, Wait, Waiting, num, rupees as inr } from "@/components/lead/parts";

type OfficeDay = { collected_today: number; receipts_today: number; enquiries: Record<string, number>; follow_ups_due: number;
  certificates_month: number; visitors_today: number; visitors_inside: number; id_cards_to_print: number };
// One fleet read per request, shared by the two places that ask.
const fleet = cache(async () => ((await transportOn()) ? getFleetSummary() : null));
const shortDate = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const addDays = (iso: string, d: number) => { const x = new Date(`${iso}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const D = "/dashboard";

export async function OfficeHome({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t } = await getT(session.school.edition);
  const higherEd = !!session.school.higherEd;
  const year = await getCurrentYear();
  const [attSpan, classSpan, feeSpan] = await Promise.all([readPeriod("office-att"), readPeriod("office-att-class"), readPeriod("office-fees")]);
  // once this school's fees are kept in Eternity Finance (0867), the counter and the fee figures are Finance's: the button opens Finance
  // and the CampusTwin fee figures (its archive) are not shown
  const showFees = !higherEd && !staffIn(session, "finance", "fees");

  return (
    <LeadHome name={session.fullName} actions={<>
      <Btn kind={higherEd ? "primary" : "secondary"} href={`${D}/announcements#new-notice`}>{t("dashboard.ctaPostNotice")}</Btn>
      {!higherEd && <Btn kind="primary" icon="fees" href={financeHref(session, "fees", "/fees/collect", `${D}/fees`)}>Collect fees</Btn>}
    </>}>
      <Row>
        <Tile title={t("todo.title")} size="c7"><Waiting session={session} /></Tile>
        <Tile title="Front office today" href={`${D}/front-desk`} size="c5"><FrontOffice /></Tile>
      </Row>
      {lead}
      <Suspense fallback={<Wait />}><Today yearId={year?.id ?? null} higherEd={higherEd} fees={showFees} t={t} /></Suspense>
      {!higherEd && year && (
        <Row>
          <Tile title="Attendance" href={`${D}/attendance`} size="c7" right={<PeriodMenu card="office-att" value={attSpan.key} />}><AttendanceTrend yearId={year.id} span={attSpan} /></Tile>
          <Tile title="Attendance by class" href={`${D}/attendance?period=month`} size="c5" right={<PeriodMenu card="office-att-class" value={classSpan.key} />}><ClassAttendance yearId={year.id} span={classSpan} /></Tile>
        </Row>
      )}
      {!higherEd && (showFees || year) && (
        <Row>
          {showFees && <Tile title="Fee collection" href={`${D}/fees?view=dayend`} size={year ? "c7" : ""} right={<PeriodMenu card="office-fees" value={feeSpan.key} />}><Fees span={feeSpan} /></Tile>}
          {year && <Tile title="Fees this year" href={`${D}/fees?view=overview`} size={showFees ? "c5" : ""}><FeesYear yearId={year.id} /></Tile>}
        </Row>
      )}
      {year && <Row><Tile title="Students by class" href={`${D}/students`}><StudentsByClass yearId={year.id} /></Tile></Row>}
      <News />
    </LeadHome>
  );
}

// ---------------------------------------------------------------- today
const officeToday = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("office_today" as never);
  return data as unknown as OfficeDay | null;
});
const sectionsMarked = cache(async () => {
  const supabase = await createClient();
  const today = todayIST();
  const [{ count }, { data: marked }] = await Promise.all([
    supabase.from("section").select("id", { count: "exact", head: true }),
    supabase.rpc("sections_marked_on" as never, { p_date: today } as never),
  ]);
  const total = count ?? 0;
  const done = Math.min(total, Number(marked ?? 0));
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0, sunday: new Date(`${today}T00:00:00Z`).getUTCDay() === 0 };
});

async function Today({ yearId, higherEd, fees, t }: { yearId: number | null; higherEd: boolean; fees: boolean; t: Awaited<ReturnType<typeof getT>>["t"] }) {
  const [s, d, att] = await Promise.all([yearId ? getOfficeStats(yearId) : null, officeToday(), sectionsMarked()]);
  return (
    <Figures items={[
      { title: t("common.students"), value: num(s?.students), href: `${D}/students` },
      !higherEd && { title: t("roles.staff"), value: num(s?.staff), href: `${D}/staff` },
      { title: "Sections marked today", value: att.sunday && !att.done ? "Sunday" : num(att.done), word: att.sunday && !att.done ? undefined : `/${num(att.total)}`, href: `${D}/attendance`, graph: att.total > 0 && <Bar pct={att.pct} label={`${att.done} of ${att.total} sections marked`} /> },
      fees && { title: "Fees today", value: inr(d?.collected_today), href: `${D}/fees?view=dayend` },
    ]} />
  );
}

async function FrontOffice() {
  const [d, f] = await Promise.all([officeToday(), fleet()]);
  return (
    <Lines none="Quiet today" items={[
      { key: "v", label: "Visitors", n: d?.visitors_today, href: `${D}/front-desk` },
      { key: "id", label: "ID cards to print", n: d?.id_cards_to_print, href: `${D}/id-card` },
      { key: "c", label: "Certificates this month", n: d?.certificates_month, href: `${D}/students` },
      { key: "b", label: "Buses running", n: f?.buses ? `${num(f.running)}/${num(f.buses)}` : null, href: `${D}/transport` },
    ]} />
  );
}

// ---------------------------------------------------------------- fees: this month against the same days last month, then 30 days
async function Fees({ span }: { span: Span }) {
  const supabase = await createClient();
  const today = todayIST();
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthStart = (() => { const d = new Date(`${monthStart}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
  const from29 = span.from;
  const from = lastMonthStart < from29 ? lastMonthStart : from29;
  const { data: rows } = await supabase.schema("fees" as never).from("fee_payment" as never)
    .select("amount, is_refund, paid_on").gte("paid_on", from).lte("paid_on", today).eq("is_test", false).limit(5000);
  const byDay = new Map<string, number>();
  for (const r of (rows ?? []) as { amount: number; is_refund: boolean | null; paid_on: string }[]) {
    byDay.set(r.paid_on, (byDay.get(r.paid_on) ?? 0) + (r.is_refund ? -1 : 1) * Number(r.amount));
  }
  const sum = (a: string, b: string) => [...byDay].reduce((s, [k, v]) => (k >= a && k <= b ? s + v : s), 0);
  const dayOfMonth = Number(today.slice(8, 10));
  const sameDayLast = addDays(lastMonthStart, dayOfMonth - 1);
  const mtd = sum(monthStart, today);
  const lastMtd = sum(lastMonthStart, sameDayLast < monthStart ? sameDayLast : addDays(monthStart, -1));
  const change = lastMtd > 0 ? Math.round(((mtd - lastMtd) / lastMtd) * 1000) / 10 : null;
  const days = Array.from({ length: span.days }, (_, i) => addDays(from29, i));
  const vals = days.map((k) => Math.max(0, byDay.get(k) ?? 0));
  const thirty = vals.reduce((a, b) => a + b, 0);
  const mid = Math.floor((days.length - 1) / 2), lastI = days.length - 1;

  return (
    <>
      <FigBlocks><FigBlock label="This month" value={inr(mtd)}><Delta pct={change} /></FigBlock><FigBlock label={span.label} value={inr(thirty)} /></FigBlocks>
      {!isOneDay(span) && <Columns label="Fees collected each day" height={150} format={inr} empty="No fees yet"
        items={thirty === 0 ? [] : days.map((k, i) => ({ key: k, label: i === 0 || i === mid || i === lastI ? shortDate(k) : "", value: vals[i], tip: `${shortDate(k)} ${inr(vals[i])}` }))} />}
    </>
  );
}

// The year's bills: collected, still to come, overdue.
async function FeesYear({ yearId }: { yearId: number }) {
  const f = await getFeeYear(yearId);
  const pct = f.billed ? Math.round((f.collected / f.billed) * 100) : 0;
  return (
    <Donut label="Fees this year" format={inr} center={{ value: `${pct}%`, label: "collected" }} empty="No fees yet"
      parts={[{ key: "in", label: "Collected", value: f.collected }, { key: "due", label: "To come", value: f.due }, { key: "late", label: "Overdue", value: f.overdue }]} />
  );
}

// ---------------------------------------------------------------- attendance
// Present share each day over the last 30 days that have attendance (the latest earlier year when this one has none).
async function AttendanceTrend({ yearId, span }: { yearId: number; span: Span }) {
  const one = isOneDay(span);
  const { days: got } = await getAttendanceDaily(yearId, one ? 2 : span.days);
  const days = one ? got.filter((d) => d.date === span.from) : got;
  if (one) {
    const d = days[0];
    return d ? <FigBlocks><FigBlock label="Present" value={fmtPct(d.pct)}><small>{num(d.present)} /{num(d.total)}</small></FigBlock></FigBlocks> : <p className="py-6 text-center text-[13.5px] text-[var(--k-muted)]">Not marked {span.label.toLowerCase()}</p>;
  }
  const last = days[days.length - 1];
  const present = days.reduce((a, d) => a + d.present, 0), total = days.reduce((a, d) => a + d.total, 0);
  const avg = total ? Math.round((present / total) * 1000) / 10 : 0;
  return (
    <>
      {days.length > 0 && <FigBlocks><FigBlock label={`Latest, ${dayLabel(last.date)}`} value={fmtPct(last.pct)} /><FigBlock label="Average" value={fmtPct(avg)} /></FigBlocks>}
      <AreaTrend label="Present each day" format={(n) => `${Math.round(n)}%`} cap={100} height={170} empty="No attendance yet"
        points={days.map((d) => ({ label: dayLabel(d.date), value: d.pct, tip: `${dayLabel(d.date)} ${fmtPct(d.pct)} (${num(d.present)}/${num(d.total)})` }))} />
    </>
  );
}
// The classes' average over the same days, in order (I to XII); below 75% in red.
async function ClassAttendance({ yearId, span }: { yearId: number; span: Span }) {
  const one = isOneDay(span);
  const { yearId: y, days: got } = await getAttendanceDaily(yearId, one ? 2 : span.days);
  const days = one ? got.filter((d) => d.date === span.from) : got;
  const ov = days.length && y ? await getAttendanceOverview(days[0].date, days[days.length - 1].date, y) : null;
  const classes = (ov?.classes ?? []).filter((c) => c.pct != null);
  return (
    <BarList label="Attendance by class" max={100} empty="No attendance yet"
      items={classes.map((c) => ({ key: String(c.id), label: c.name, value: c.pct ?? 0, text: fmtPct(c.pct ?? 0), color: (c.pct ?? 0) < 75 ? "var(--k-alert)" : undefined, note: `${c.name}: ${num(c.present)}/${num(c.total)}` }))} />
  );
}

// Students enrolled this year in each class, girls and boys stacked. A class's bar opens its sections.
async function StudentsByClass({ yearId }: { yearId: number }) {
  const [rows, secs] = await Promise.all([getClassGender(yearId), getSectionGender(yearId)]);
  return <StudentsDrill classes={rows} sections={secs} />;
}
