// Office Home (desktop). Visual language: docs/design/campustwin/visual-language.md
// Semrush report skeleton: full-width cards stacked; sections inside one card; links in the card head.
import { Suspense, cache } from "react";
import Link from "@/components/ui/hover-link";
import { Icon, type IconName } from "@/components/console/icons";
import { getCurrentYear, type Session } from "@/lib/session";
import { getT } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { getOfficeStats } from "@/lib/data/dashboard";
import { getTodo } from "@/lib/data/todo";
import { getAnnouncements } from "@/lib/data/announcements";
import { getFleetSummary } from "@/lib/data/transport";
import { transportOn } from "@/lib/transport-on";
import { Card, Metric, Gauge, Clear, Badge, CAT, AreaTrend, BarList, Columns, Donut, fmtPct, type Tone } from "@/ui/parts";
import { getAttendanceOverview } from "@/lib/data/attendance";
import { getAttendanceDaily, getClassGender, getFeeYear, dayLabel } from "@/lib/data/charts";
import { todayIST } from "@/components/fees/shared";

type OfficeDay = { collected_today: number; receipts_today: number; enquiries: Record<string, number>; follow_ups_due: number;
  certificates_month: number; visitors_today: number; visitors_inside: number; id_cards_to_print: number };
// One fleet read per request, shared by the two places that ask.
const fleet = cache(async () => ((await transportOn()) ? getFleetSummary() : null));
const inr = (n: number) => `₹${Math.round(Number(n)).toLocaleString("en-IN")}`;
const num = (n: number) => Number(n).toLocaleString("en-IN");
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const shortDate = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const addDays = (iso: string, d: number) => { const x = new Date(`${iso}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };

// Short labels for the work list (the long sentences live in i18n for other screens).
const TODO_LABEL: Record<string, string> = {
  attendance: "Sections not marked", marks: "Marks not shared", enquiries: "Enquiries to call back",
  overdue: "Bills past due", letters: "Fee letter requests", staffLeave: "Leave requests", desk: "Open requests",
};
const TODO_ICON: Record<string, IconName> = {
  attendance: "attendance", marks: "exams", enquiries: "enquiry", overdue: "fees", letters: "fees", staffLeave: "staff", desk: "pulse",
};


// Page skeleton, as a Semrush report (owner, 4 Dec: "stuck with our old skeleton"): title row, then FULL-WIDTH
// cards stacked down the page. 1) Summary: one row of figures split by rules. 2) Fee collection: figures and a
// wide 30-day chart. 3) Today: work, attendance and front office as parts of ONE card. 4) Notices and events
// as two parts of one card. No grid of small tiles, no lone buttons at card feet.
export async function OfficeHome({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t } = await getT(session.school.edition);
  const higherEd = !!session.school.higherEd;
  const year = await getCurrentYear();

  return (
    <div className="flex flex-col gap-5">
      <header className="flex min-h-8 flex-wrap items-center justify-between gap-4">
        <h1 className="ct-h1">Home</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/announcements#new-notice" className="ct-btn"><Icon name="new" size={16} />Notice</Link>
          <Link href="/dashboard/admissions" className="ct-btn"><Icon name="enquiry" size={16} />Enquiries</Link>
          {!higherEd && <Link href="/dashboard/fees" className="ct-btn ct-btn-primary"><Icon name="fees" size={16} />Collect fees</Link>}
        </div>
      </header>
      {lead}

      <Suspense fallback={<div className="ct-card h-[120px]" />}><SummaryCard yearId={year?.id ?? null} higherEd={higherEd} t={t} /></Suspense>

      {/* each card only as wide as its content; the rest of the row holds the next card */}
      <div className="grid gap-5 lg:grid-cols-12">
        {!higherEd && <div className="flex lg:col-span-8"><Suspense fallback={<div className="ct-card h-[220px] w-full" />}><FeesCard /></Suspense></div>}
        <div className={`flex ${higherEd ? "lg:col-span-12" : "lg:col-span-4"}`}><Suspense fallback={<div className="ct-card h-[220px] w-full" />}><WorkCard session={session} title={t("todo.title")} /></Suspense></div>
      </div>
      {!higherEd && year && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="flex lg:col-span-8"><Suspense fallback={<div className="ct-card h-[300px] w-full" />}><AttendanceTrendCard yearId={year.id} /></Suspense></div>
          <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[300px] w-full" />}><ClassAttendanceCard yearId={year.id} /></Suspense></div>
        </div>
      )}
      {year && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className={`flex ${higherEd ? "lg:col-span-12" : "lg:col-span-8"}`}><Suspense fallback={<div className="ct-card h-[280px] w-full" />}><StudentsByClassCard yearId={year.id} /></Suspense></div>
          {!higherEd && <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[280px] w-full" />}><FeesYearCard yearId={year.id} /></Suspense></div>}
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-12">
        {!higherEd && <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[220px] w-full" />}><AttendanceCard /></Suspense></div>}
        <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[220px] w-full" />}><FrontOfficeCard /></Suspense></div>
        <div className={`flex ${higherEd ? "lg:col-span-8" : "lg:col-span-4"}`}><Suspense fallback={<div className="ct-card h-[220px] w-full" />}><NewsCard noticesTitle={t("announce.title")} /></Suspense></div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- summary (Semrush "Summary": one row of figures)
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

async function SummaryCard({ yearId, higherEd, t }: { yearId: number | null; higherEd: boolean; t: Awaited<ReturnType<typeof getT>>["t"] }) {
  const [s, d, att, f] = await Promise.all([yearId ? getOfficeStats(yearId) : null, officeToday(), sectionsMarked(), fleet()]);
  const open = Object.values(d?.enquiries ?? {}).reduce((a, b) => a + Number(b), 0);
  return (
    <Card title="Summary" meta={new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(new Date())}>
      <div className="ct-metrics is-even gap-y-4">
        <Metric label={t("common.students")} value={num(s?.students ?? 0)} href="/dashboard/students" />
        {!higherEd && <Metric label={t("roles.staff")} value={num(s?.staff ?? 0)} href="/dashboard/staff" />}
        <Metric label="Attendance marked" value={`${att.pct}%`} zero={!att.pct} href="/dashboard/attendance"
          note={att.sunday ? "Sunday" : `${num(att.done)}/${num(att.total)}`} />
        {!higherEd && <Metric label="Fees today" value={inr(d?.collected_today ?? 0)} zero={!d?.collected_today} kind="in" href="/dashboard/fees?view=dayend" />}
        <Metric label="Enquiries" value={num(open)} zero={!open} href="/dashboard/admissions"
          note={d?.follow_ups_due ? `${num(d.follow_ups_due)} due` : undefined} />
        {f?.buses ? <Metric label="Buses running" value={`${num(f.running)}/${num(f.buses)}`} zero={!f.running} href="/dashboard/transport"
          note={`${num(f.riders)} riders`} /> : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- side-by-side cards
async function WorkCard({ session, title }: { session: Session; title: string }) {
  const todo = await getTodo(session);
  return (
    <Card title={title} className="w-full">
      {todo.length === 0 ? <Clear title="All caught up" /> : (
        <ul>{todo.map((i) => <Row key={i.key} href={i.href} icon={TODO_ICON[i.key] ?? "pulse"} tone="blue" label={TODO_LABEL[i.key] ?? i.key} value={i.count} due />)}</ul>
      )}
    </Card>
  );
}

async function AttendanceCard() {
  const att = await sectionsMarked();
  return (
    <Card title="Attendance marked" href="/dashboard/attendance" more="View" className="w-full">
      <div className="flex items-center gap-4">
        <Gauge pct={att.pct} size={96} label={`${att.pct}% of sections marked`} />
        <div>
          <span className="ct-fig text-[24px]">{att.pct}%</span>
          <div className="ct-meta mt-1 tabular-nums">{num(att.done)}/{num(att.total)} sections</div>
        </div>
      </div>
      <div className="mt-4">
        {att.sunday ? <Badge tone="slate">Sunday</Badge> : att.done === att.total && att.total ? <Badge tone="ok">All marked</Badge> : <Badge tone="warn">{num(att.total - att.done)} to mark</Badge>}
      </div>
    </Card>
  );
}

async function FrontOfficeCard() {
  const d = await officeToday();
  const enq = d?.enquiries ?? {};
  const open = Object.values(enq).reduce((a, b) => a + Number(b), 0);
  return (
    <Card title="Front office" href="/dashboard/front-desk" more="View" className="w-full">
      {open > 0 && <div className="mb-4"><Donut size={104} stroke={14} label="Open enquiries by stage" center={{ value: num(open), label: "open" }}
        parts={STAGES.map((s) => ({ key: s.key, label: s.label, value: Number(enq[s.key] ?? 0), color: s.color }))} /></div>}
      <ul className="-mt-1">
        <Row href="/dashboard/front-desk" icon="visitor" tone="violet" label="Visitors" value={d?.visitors_today ?? 0}
          note={d?.visitors_inside ? `${num(d.visitors_inside)} inside` : undefined} />
        <Row href="/dashboard/id-card" icon="idcard" tone="sky" label="ID cards to print" value={d?.id_cards_to_print ?? 0} due />
        <Row href="/dashboard/students" icon="exams" tone="blue" label="Certificates" value={d?.certificates_month ?? 0} />
      </ul>
    </Card>
  );
}

// Notices (latest three) and what is coming up, stacked in one card.
async function NewsCard({ noticesTitle }: { noticesTitle: string }) {
  const supabase = await createClient();
  const [notices, { data: future }] = await Promise.all([
    getAnnouncements(3),
    supabase.from("event").select("id, title, start_date").gte("start_date", todayIST()).order("start_date", { ascending: true }).limit(2),
  ]);
  const events = future ?? [];
  return (
    <Card title={noticesTitle} href="/dashboard/announcements" more="View all" className="w-full">
      {notices.length === 0 ? <div className="ct-meta">No notices yet</div> : (
        <ul className="-my-1">
          {notices.map((a) => (
            <li key={a.id}>
              <Link href="/dashboard/announcements" className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-1.5">
                <DateTile iso={a.published_at} tone="violet" />
                <span className="min-w-0 flex-1 truncate text-[14px] text-[var(--ct-link)]">{a.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center gap-2 border-t border-[var(--ct-line)] pt-3 text-[14px]">
        <span className="font-medium">Coming up</span>
        {events.length === 0
          ? <><span className="text-[var(--ct-muted)]">Nothing yet</span><Link href="/dashboard/calendar" className="ml-auto text-[var(--ct-link)] hover:underline">Add event</Link></>
          : <Link href="/dashboard/calendar" className="ml-auto min-w-0 truncate text-[var(--ct-link)] hover:underline">{events[0].title} {shortDate(events[0].start_date)}</Link>}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- fees
// This month so far vs the same days last month (delta), today, 30 days; then 30 days as columns.
async function FeesCard() {
  const supabase = await createClient();
  const today = todayIST();
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthStart = (() => { const d = new Date(`${monthStart}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
  const from29 = addDays(today, -29);
  const from = lastMonthStart < from29 ? lastMonthStart : from29;
  const [{ data: rows }, { data: day }] = await Promise.all([
    supabase.schema("fees" as never).from("fee_payment" as never)
      .select("amount, is_refund, paid_on").gte("paid_on", from).lte("paid_on", today).eq("is_test", false).limit(5000),
    supabase.rpc("office_today" as never),
  ]);
  const d = day as unknown as OfficeDay | null;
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
  const days = Array.from({ length: 30 }, (_, i) => addDays(from29, i));
  const vals = days.map((k) => Math.max(0, byDay.get(k) ?? 0));
  const max = Math.max(...vals, 1);
  const thirty = vals.reduce((a, b) => a + b, 0);
  const month = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(`${monthStart}T00:00:00Z`));
  const todayAmt = d?.collected_today ?? 0;

  return (
    <Card icon="fees" title="Fee collection" href="/dashboard/fees?view=dayend" more="View day end" className="w-full">
      <div className="ct-metrics">
        <Metric label={`${month} so far`} info="Fees received this month, less refunds, compared with the same days last month."
          value={inr(mtd)} zero={!mtd} kind="in" size={28} delta={change} />
        <Metric label="Today" value={inr(todayAmt)} zero={!todayAmt} href="/dashboard/fees?view=dayend"
          note={plural(d?.receipts_today ?? 0, "receipt")} />
        <Metric label="Last 30 days" value={inr(thirty)} zero={!thirty} href="/dashboard/fees?view=overview" />
      </div>
      {thirty === 0 ? (
        // nothing to chart: one line, not an empty chart
        <div className="mt-4 flex items-center gap-2 border-t border-[var(--ct-line)] pt-4 text-[14px]">
          <span className="text-[var(--ct-muted)]">No fees collected in the last 30 days.</span>
          <Link href="/dashboard/fees" className="font-medium text-[var(--ct-link)] hover:underline">Collect the first fee</Link>
        </div>
      ) : (
        <div className="relative pt-6">
          <div className="ct-cols" role="img" aria-label={`Fees collected each day, last 30 days: ${inr(thirty)} in all`}>
            {days.map((k, i) => (
              <span key={k} className={`ct-col${k === today ? " is-today" : ""}`}>
                <i style={{ height: `${Math.max(2, (vals[i] / max) * 100)}%`, ["--i" as string]: i } as React.CSSProperties} />
                <b>{shortDate(k)} {inr(vals[i])}</b>
              </span>
            ))}
          </div>
          <div className="ct-meta mt-2 flex justify-between"><span>{shortDate(days[0])}</span><span>Today</span></div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- charts
// Present share each day over the last 30 days that have attendance (the latest earlier year when this one has none).
async function AttendanceTrendCard({ yearId }: { yearId: number }) {
  const { days } = await getAttendanceDaily(yearId, 30);
  const last = days[days.length - 1];
  const present = days.reduce((a, d) => a + d.present, 0), total = days.reduce((a, d) => a + d.total, 0);
  const avg = total ? Math.round((present / total) * 1000) / 10 : 0;
  return (
    <Card icon="attendance" title="Attendance trend" meta={days.length ? `Present each day, last ${days.length} days marked` : undefined}
      href="/dashboard/attendance" more="View" className="w-full">
      {days.length > 0 && (
        <div className="ct-metrics mb-5">
          <Metric label={`Latest ${dayLabel(last.date)}`} value={fmtPct(last.pct)} kind={last.pct >= 90 ? "in" : last.pct < 75 ? "bad" : "neutral"} note={`${num(last.present)}/${num(last.total)}`} />
          <Metric label="Average" value={fmtPct(avg)} kind={avg >= 90 ? "in" : avg < 75 ? "bad" : "neutral"} />
          <Metric label="Lowest day" value={fmtPct(Math.min(...days.map((d) => d.pct)))} />
        </div>
      )}
      <AreaTrend label="Present each day" format={(n) => `${Math.round(n)}%`} cap={100} height={170} empty="No attendance marked yet"
        points={days.map((d) => ({ label: dayLabel(d.date), value: d.pct, tip: `${dayLabel(d.date)} ${fmtPct(d.pct)} (${num(d.present)}/${num(d.total)})` }))} />
    </Card>
  );
}

// Class-wise average over the same days as the trend, classes in order (I to XII); below 75% in burnt orange.
async function ClassAttendanceCard({ yearId }: { yearId: number }) {
  const { yearId: y, days } = await getAttendanceDaily(yearId, 30);
  const ov = days.length && y ? await getAttendanceOverview(days[0].date, days[days.length - 1].date, y) : null;
  const classes = (ov?.classes ?? []).filter((c) => c.pct != null);
  return (
    <Card icon="attendance" title="By class" meta={classes.length ? `Average, ${dayLabel(days[0].date)} to ${dayLabel(days[days.length - 1].date)}` : undefined} className="w-full">
      <BarList label="Attendance by class" max={100} empty="No attendance marked yet"
        items={classes.map((c) => ({ key: String(c.id), label: c.name, value: c.pct ?? 0, text: fmtPct(c.pct ?? 0), color: (c.pct ?? 0) < 75 ? "var(--ct-bad)" : CAT[0], note: `${c.name}: ${num(c.present)}/${num(c.total)}` }))} />
    </Card>
  );
}

// Students enrolled this year in each class, girls and boys stacked.
async function StudentsByClassCard({ yearId }: { yearId: number }) {
  const rows = await getClassGender(yearId);
  const girls = rows.reduce((a, r) => a + r.girls, 0), boys = rows.reduce((a, r) => a + r.boys, 0), other = rows.reduce((a, r) => a + r.other, 0);
  const series = [{ label: "Girls", color: CAT[2] }, { label: "Boys", color: CAT[0] }, ...(other ? [{ label: "Not given", color: CAT[4] }] : [])];
  return (
    <Card icon="students" title="Students by class" meta={rows.length ? `${num(girls + boys + other)} enrolled this year` : undefined}
      href="/dashboard/students" more="View" className="w-full">
      <Columns label="Students by class" height={150} series={series} empty="No students enrolled yet"
        items={rows.map((r) => ({ key: String(r.id), label: r.name, value: r.girls + r.boys + r.other, parts: other ? [r.girls, r.boys, r.other] : [r.girls, r.boys] }))} />
    </Card>
  );
}

// The year's bills: collected, still to come, overdue.
async function FeesYearCard({ yearId }: { yearId: number }) {
  const f = await getFeeYear(yearId);
  const pct = f.billed ? Math.round((f.collected / f.billed) * 100) : 0;
  return (
    <Card icon="fees" title="Fees this year" meta={f.billed ? `${inr(f.billed)} billed` : undefined} href="/dashboard/fees?view=overview" more="View" className="w-full">
      <Donut label="Fees this year" format={inr} center={{ value: `${pct}%`, label: "collected" }} empty="No fees billed this year yet"
        parts={[
          { key: "in", label: "Collected", value: f.collected, color: CAT[1] },
          { key: "due", label: "To come", value: f.due, color: CAT[0] },
          { key: "late", label: "Overdue", value: f.overdue, color: CAT[3] },
        ]} />
    </Card>
  );
}

// ---------------------------------------------------------------- front office today
const STAGES: { key: string; label: string; color: string }[] = [
  { key: "new", label: "New", color: CAT[0] },
  { key: "contacted", label: "Called", color: CAT[1] },
  { key: "visit_scheduled", label: "Visit", color: CAT[2] },
  { key: "applied", label: "Applied", color: CAT[3] },
];


// A list row (no icon tile): the name (black, regular), the value (bold, blue = opens the page; amber when it waits on you).
function Row({ href, label, value, note, due }: { href: string; icon: IconName; tone: Tone; label: string; value: number; note?: string; due?: boolean }) {
  return (
    <li>
      <Link href={href} className="ct-row-link -mx-2 flex min-h-10 items-center gap-3 border-b border-[var(--ct-line)] px-2 py-1.5 last:border-b-0">
        <span className="text-[14px]">{label}</span>
        {note && <span className="ct-meta">{note}</span>}
        <span className={`ct-fig ml-auto text-[16px] ${!value ? "is-zero" : due ? "v-due" : "ct-fig-link"}`}>{num(value)}</span>
      </Link>
    </li>
  );
}

// ---------------------------------------------------------------- notices and events
function DateTile({ iso, tone = "slate" }: { iso: string; tone?: Tone }) {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return (
    <span className={`t-${tone} flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-[8px] leading-none`} style={{ background: "var(--tone-soft)" }}>
      <span className="text-[10px] font-semibold" style={{ color: "var(--tone-ink)" }}>{new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(dt)}</span>
      <span className="ct-fig mt-0.5 text-[15px]">{dt.getUTCDate()}</span>
    </span>
  );
}


