// Office Home (desktop). Visual language: docs/design/campustwin/visual-language.md
// Semrush-style cards: 16px title over a rule, labels black and regular, values bold and coloured by meaning
// (blue = opens a page), one real visual per figure, a small "View details" button at the foot.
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
import { Card, Metric, Split, Gauge, Clear, Empty, MoneyMark, Badge, CAT, type Tone } from "@/ui/parts";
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


export async function OfficeHome({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t } = await getT(session.school.edition);
  const higherEd = !!session.school.higherEd;
  const year = await getCurrentYear();

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="ct-h1">Home</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/announcements#new-notice" className="ct-btn">{t("dashboard.ctaPostNotice")}</Link>
          <Link href="/dashboard/admissions" className="ct-btn">Admission enquiries</Link>
          {!higherEd && <Link href="/dashboard/fees" className="ct-btn ct-btn-primary">Collect fees</Link>}
        </div>
      </header>
      {lead}

      {!higherEd && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Suspense fallback={<div className="ct-card h-[300px] lg:col-span-8" />}><FeesCard /></Suspense>
          <Suspense fallback={<div className="ct-card h-[300px] lg:col-span-4" />}><FrontOfficeCard /></Suspense>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <Suspense fallback={<div className="ct-card h-[240px] lg:col-span-4" />}><WorkCard session={session} title={t("todo.title")} /></Suspense>
        {!higherEd && <Suspense fallback={<div className="ct-card h-[240px] lg:col-span-4" />}><AttendanceCard /></Suspense>}
        <Suspense fallback={<div className="ct-card h-[240px] lg:col-span-4" />}>
          <BusesCard fallback={<YearCard yearId={year?.id ?? null} higherEd={higherEd} t={t} />} />
        </Suspense>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Suspense fallback={<div className="ct-card h-[260px] lg:col-span-4" />}><NoticesCard title={t("announce.title")} /></Suspense>
        <Suspense fallback={<div className="ct-card h-[260px] lg:col-span-4" />}><EventsCard /></Suspense>
        <BusesOn yes={<YearCard yearId={year?.id ?? null} higherEd={higherEd} t={t} />} />
      </div>
    </div>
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
    <Card icon="fees" title="Fee collection" href="/dashboard/fees?view=dayend" more="View day end" className="lg:col-span-8">
      <div className="ct-metrics">
        <Metric label={`${month} so far`} info="Fees received this month, less refunds, compared with the same days last month."
          value={inr(mtd)} zero={!mtd} kind="in" size={28} delta={change} mark={<MoneyMark kind="in" size={24} />} />
        <Metric label="Today" value={inr(todayAmt)} zero={!todayAmt} href="/dashboard/fees?view=dayend"
          note={plural(d?.receipts_today ?? 0, "receipt")} />
        <Metric label="Last 30 days" value={inr(thirty)} zero={!thirty} href="/dashboard/fees?view=overview" />
      </div>
      <div className="relative mt-auto pt-6">
        {thirty === 0 && (
          <div className="absolute inset-x-0 top-6 bottom-7 z-[1] flex items-center justify-center gap-3">
            <MoneyMark kind="billed" size={28} />
            <span className="text-left">
              <span className="block text-[14px] font-semibold">No fees collected in the last 30 days</span>
              <Link href="/dashboard/fees" className="text-[13px] font-medium text-[var(--ct-link)] hover:underline">Collect the first fee</Link>
            </span>
          </div>
        )}
        <div className={`ct-cols${thirty === 0 ? " is-empty" : ""}`} role="img" aria-label={`Fees collected each day, last 30 days: ${inr(thirty)} in all`}>
          {days.map((k, i) => (
            <span key={k} className={`ct-col${k === today ? " is-today" : ""}`}>
              <i style={{ height: `${Math.max(2, (vals[i] / max) * 100)}%`, ["--i" as string]: i } as React.CSSProperties} />
              <b>{shortDate(k)} · {inr(vals[i])}</b>
            </span>
          ))}
        </div>
        <div className="ct-meta mt-2 flex justify-between"><span>{shortDate(days[0])}</span><span>Today</span></div>
      </div>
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

async function FrontOfficeCard() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("office_today" as never);
  const d = data as unknown as OfficeDay | null;
  if (!d) return <div className="ct-card lg:col-span-4" />;
  const enq = d.enquiries ?? {};
  const open = Object.values(enq).reduce((a, b) => a + Number(b), 0);
  return (
    <Card icon="admissions" title="Front office today" href="/dashboard/front-desk" more="View front desk" className="lg:col-span-4">
      <div className="flex items-start justify-between gap-3">
        <Metric label="Open enquiries" value={num(open)} zero={!open} href="/dashboard/admissions" />
        {d.follow_ups_due > 0 && <Badge tone="warn">{plural(d.follow_ups_due, "call")} due</Badge>}
      </div>
      <div className="mt-3">
        {open > 0
          ? <Split label="Open enquiries by stage" parts={STAGES.map((s) => ({ key: s.key, label: s.label, value: Number(enq[s.key] ?? 0), text: num(Number(enq[s.key] ?? 0)), color: s.color }))} />
          : <><div className="ct-split" /><div className="ct-meta mt-2">No enquiries waiting</div></>}
      </div>
      <ul className="mt-4 border-t border-[var(--ct-line)] pt-1">
        <Row href="/dashboard/front-desk" icon="visitor" tone="violet" label="Visitors" value={d.visitors_today}
          note={d.visitors_inside ? `${num(d.visitors_inside)} inside` : undefined} />
        <Row href="/dashboard/id-card" icon="idcard" tone="sky" label="ID cards to print" value={d.id_cards_to_print} due />
        <Row href="/dashboard/students" icon="exams" tone="blue" label="Certificates this month" value={d.certificates_month} />
      </ul>
    </Card>
  );
}

// A list row: tinted icon tile, the name (black, regular), the value (bold, blue = opens the page; amber when it waits on you).
function Row({ href, icon, tone, label, value, note, due }: { href: string; icon: IconName; tone: Tone; label: string; value: number; note?: string; due?: boolean }) {
  return (
    <li>
      <Link href={href} className="ct-row-link -mx-2 flex min-h-10 items-center gap-3 px-2 py-1.5">
        <span className={`ct-tile t-${tone}`}><Icon name={icon} size={16} /></span>
        <span className="text-[14px]">{label}</span>
        {note && <span className="ct-meta">{note}</span>}
        <span className={`ct-fig ml-auto text-[16px] ${!value ? "is-zero" : due ? "v-due" : "ct-fig-link"}`}>{num(value)}</span>
      </Link>
    </li>
  );
}

// ---------------------------------------------------------------- today's work
async function WorkCard({ session, title }: { session: Session; title: string }) {
  const todo = await getTodo(session);
  return (
    <Card icon="pulse" title={title} className="lg:col-span-4">
      {todo.length === 0 ? (
        <Clear title="All caught up" line="Nothing is waiting for you right now." />
      ) : (
        <ul>
          {todo.map((i) => (
            <Row key={i.key} href={i.href} icon={TODO_ICON[i.key] ?? "pulse"} tone={i.key === "overdue" ? "teal" : "blue"} label={TODO_LABEL[i.key] ?? i.key} value={i.count} due />
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- attendance marked (a score out of 100: gauge)
async function AttendanceCard() {
  const supabase = await createClient();
  const today = todayIST();
  const [{ count }, { data: marked }] = await Promise.all([
    supabase.from("section").select("id", { count: "exact", head: true }),
    supabase.rpc("sections_marked_on" as never, { p_date: today } as never),
  ]);
  const total = count ?? 0;
  const done = Math.min(total, Number(marked ?? 0));
  const pct = total ? Math.round((done / total) * 100) : 0;
  const sunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0;
  return (
    <Card icon="attendance" title="Attendance marked" href="/dashboard/attendance" more="View attendance" className="lg:col-span-4">
      <div className="flex items-end gap-4">
        <Gauge pct={pct} size={88} label={`${pct}% of sections marked`} />
        <Metric label="Sections marked" value={`${pct}%`} zero={!pct} href="/dashboard/attendance"
          note={`${num(done)} of ${plural(total, "section")}`} />
      </div>
      <div className="mt-4 flex items-center gap-2">
        {sunday ? <Badge tone="slate">Sunday</Badge> : done === total && total ? <Badge tone="ok">All marked</Badge> : <Badge tone="warn">{num(total - done)} to mark</Badge>}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- buses
async function BusesOn({ yes }: { yes: React.ReactNode }) {
  const f = await fleet();
  return f?.buses ? <>{yes}</> : null;
}

async function BusesCard({ fallback }: { fallback: React.ReactNode }) {
  const f = await fleet();
  if (!f?.buses) return <>{fallback}</>;
  const idle = Math.max(0, f.buses - f.running);
  return (
    <Card icon="transport" title="Buses" href="/dashboard/transport" more="View live map" className="lg:col-span-4">
      <div className="ct-metrics">
        <Metric label="On the road" value={`${num(f.running)} / ${num(f.buses)}`} zero={!f.running} href="/dashboard/transport" />
        <Metric label="Riders" value={num(f.riders)} href="/dashboard/transport" />
      </div>
      <div className="ct-units mt-4" role="img" aria-label={`${f.running} running, ${f.stale} without signal, ${idle} parked`}>
        {Array.from({ length: Math.min(f.buses, 40) }, (_, i) => (
          <i key={i} className={i < f.running - f.stale ? "on" : i < f.running ? "warn" : ""} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--ct-text-2)]">
        <span className="inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: "var(--ct-c1)" }} />Running</span>
        <span className="inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: "#e9ecf5" }} />Parked {num(idle)}</span>
        {f.stale > 0 && <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ct-warn)]"><i className="ct-dot" style={{ background: "var(--ct-warn)" }} />No signal {num(f.stale)}</span>}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- this year
async function YearCard({ yearId, higherEd, t }: { yearId: number | null; higherEd: boolean; t: Awaited<ReturnType<typeof getT>>["t"] }) {
  const s = yearId ? await getOfficeStats(yearId) : null;
  const rows: { k: string; v: number | null; href: string; icon: IconName; tone: Tone }[] = [
    { k: t("common.students"), v: s?.students ?? 0, href: "/dashboard/students", icon: "students", tone: "sky" },
    ...(!higherEd ? [{ k: t("roles.staff"), v: s?.staff ?? 0, href: "/dashboard/staff", icon: "staff" as IconName, tone: "slate" as Tone }] : []),
    { k: t("nav.allotments"), v: s?.allotments ?? 0, href: "/dashboard/allotments", icon: "classes", tone: "blue" },
    higherEd
      ? { k: t("marks.released"), v: s?.released ?? 0, href: "/dashboard/marks", icon: "exams", tone: "violet" }
      : { k: t("nav.reportCards"), v: null, href: "/dashboard/report-cards", icon: "exams", tone: "violet" },
  ];
  return (
    <Card icon="institution" title="This year" className="lg:col-span-4">
      <ul>
        {rows.map((r) => r.v === null ? (
          <li key={r.k}>
            <Link href={r.href} className="ct-row-link -mx-2 flex min-h-10 items-center gap-3 px-2 py-1.5">
              <span className={`ct-tile t-${r.tone}`}><Icon name={r.icon} size={16} /></span>
              <span className="text-[14px]">{r.k}</span>
              <span className="ml-auto text-[13px] font-semibold text-[var(--ct-link)]">Print</span>
            </Link>
          </li>
        ) : <Row key={r.k} href={r.href} icon={r.icon} tone={r.tone} label={r.k} value={r.v} />)}
      </ul>
    </Card>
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

async function NoticesCard({ title }: { title: string }) {
  const notices = await getAnnouncements(4);
  return (
    <Card icon="announcements" title={title} href="/dashboard/announcements" more="View all notices" className="lg:col-span-4">
      {notices.length === 0 ? (
        <Empty icon="announcements" title="No notices yet" action={<Link href="/dashboard/announcements#new-notice" className="ct-btn ct-btn-primary">Post a notice</Link>} />
      ) : (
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
    </Card>
  );
}

async function EventsCard() {
  const supabase = await createClient();
  const today = todayIST();
  const { data: future } = await supabase.from("event").select("id, title, event_type, start_date").gte("start_date", today).order("start_date", { ascending: true }).limit(4);
  const rows = future ?? [];
  return (
    <Card icon="calendar" title="Coming up" href="/dashboard/calendar" more="View calendar" className="lg:col-span-4">
      {rows.length === 0 ? (
        <Empty icon="calendar" title="Nothing coming up" line="Holidays, exams and events show here."
          action={<Link href="/dashboard/calendar" className="ct-btn">Add an event</Link>} />
      ) : (
        <ul className="-my-1">
          {rows.map((e) => (
            <li key={e.id}>
              <Link href="/dashboard/calendar" className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-1.5">
                <DateTile iso={e.start_date} tone="blue" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-[var(--ct-link)]">{e.title}</span>
                  <span className="ct-meta block capitalize">{e.event_type}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
