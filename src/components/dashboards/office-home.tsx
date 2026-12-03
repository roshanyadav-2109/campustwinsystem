// Office Home (desktop). Visual language: docs/design/campustwin/visual-language.md
// Each card answers one question with one figure and one small visual; words are labels, not sentences.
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

// A white card: icon + title, an optional "Open" link, then its body.
function Card({ icon, title, href, more = "Open", className = "", children }: {
  icon: IconName; title: string; href?: string; more?: string; className?: string; children: React.ReactNode;
}) {
  return (
    <section className={`ct-card flex flex-col p-5 ${className}`}>
      <div className="ct-card-head">
        <Icon name={icon} size={16} className="ct-ico" />
        <h2>{title}</h2>
        {href && <Link href={href} className="ct-more">{more}<Icon name="chevron-right" size={14} /></Link>}
      </div>
      {children}
    </section>
  );
}

export async function OfficeHome({ session, lead }: { session: Session; lead?: React.ReactNode }) {
  const { t } = await getT(session.school.edition);
  const higherEd = !!session.school.higherEd;
  const year = await getCurrentYear();
  const first = session.fullName.split(" ").slice(-1)[0];
  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(new Date());

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <header className="mb-1 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ct-h1">{t("dashboard.hello", { name: first })}</h1>
          <p className="ct-sub mt-1">{today}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/announcements#new-notice" className="ct-btn">{t("dashboard.ctaPostNotice")}</Link>
          <Link href="/dashboard/admissions" className="ct-btn">Admission enquiries</Link>
          {!higherEd && <Link href="/dashboard/fees" className="ct-btn ct-btn-primary">Collect fees</Link>}
        </div>
      </header>
      {lead}

      {!higherEd && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Suspense fallback={<div className="ct-card h-[236px] lg:col-span-8" />}><FeesCard /></Suspense>
          <Suspense fallback={<div className="ct-card h-[236px] lg:col-span-4" />}><FrontOfficeCard /></Suspense>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <Suspense fallback={<div className="ct-card h-[200px] lg:col-span-4" />}><WorkCard session={session} title={t("todo.title")} /></Suspense>
        {!higherEd && <Suspense fallback={<div className="ct-card h-[200px] lg:col-span-4" />}><AttendanceCard /></Suspense>}
        <Suspense fallback={<div className="ct-card h-[200px] lg:col-span-4" />}>
          <BusesCard fallback={<YearCard yearId={year?.id ?? null} higherEd={higherEd} t={t} />} />
        </Suspense>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Suspense fallback={<div className="ct-card h-[220px] lg:col-span-4" />}><NoticesCard title={t("announce.title")} /></Suspense>
        <Suspense fallback={<div className="ct-card h-[220px] lg:col-span-4" />}><EventsCard /></Suspense>
        <BusesOn yes={<YearCard yearId={year?.id ?? null} higherEd={higherEd} t={t} />} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- fees
// This month so far vs the same days last month, and 30 days as thin columns.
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
  const change = lastMtd > 0 ? Math.round(((mtd - lastMtd) / lastMtd) * 100) : null;
  const days = Array.from({ length: 30 }, (_, i) => addDays(from29, i));
  const vals = days.map((k) => Math.max(0, byDay.get(k) ?? 0));
  const max = Math.max(...vals, 1);
  const thirty = vals.reduce((a, b) => a + b, 0);
  const month = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: "UTC" }).format(new Date(`${monthStart}T00:00:00Z`));

  return (
    <Card icon="fees" title="Fee collection" href="/dashboard/fees?view=dayend" more="Day end" className="lg:col-span-8">
      <div className="mt-4 flex flex-wrap items-start gap-x-8 gap-y-3">
        <div>
          <div className="ct-meta">{month} so far</div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className={`ct-fig text-[34px]${mtd ? "" : " is-zero"}`}>{inr(mtd)}</span>
            {change !== null && (
              <span className={`inline-flex items-center gap-0.5 text-[13px] font-semibold ${change >= 0 ? "ct-up" : "ct-down"}`}>
                <Icon name={change >= 0 ? "arrow-up" : "arrow-down"} size={14} />{Math.abs(change)}%
                <span className="ml-1 font-medium text-[var(--ct-muted)]">vs last month</span>
              </span>
            )}
          </div>
        </div>
        <div className="border-l border-[var(--ct-line)] pl-6">
          <div className="ct-meta">Today</div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={`ct-fig text-[24px]${d?.collected_today ? "" : " is-zero"}`}>{inr(d?.collected_today ?? 0)}</span>
            <span className="ct-meta">{plural(d?.receipts_today ?? 0, "receipt")}</span>
          </div>
        </div>
        <div className="border-l border-[var(--ct-line)] pl-6">
          <div className="ct-meta">Last 30 days</div>
          <div className="mt-3"><span className={`ct-fig text-[24px]${thirty ? "" : " is-zero"}`}>{inr(thirty)}</span></div>
        </div>
      </div>
      <div className="relative mt-auto pt-8">
        {thirty === 0 && (
          <div className="absolute inset-x-0 top-8 bottom-7 z-[1] flex flex-col items-center justify-center gap-1 text-center">
            <span className="text-[14px] font-medium">No fees collected in the last 30 days</span>
            <Link href="/dashboard/fees" className="ct-meta ct-link">Collect the first fee</Link>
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
        <div className="mt-2 flex justify-between ct-meta"><span>{shortDate(days[0])}</span><span>Today</span></div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- front office today
const STAGES: { key: string; label: string; color: string }[] = [
  { key: "new", label: "New", color: "#17171a" },
  { key: "contacted", label: "Called", color: "#5b5b63" },
  { key: "visit_scheduled", label: "Visit", color: "#a3a3ab" },
  { key: "applied", label: "Applied", color: "#d8d5ce" },
];

async function FrontOfficeCard() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("office_today" as never);
  const d = data as unknown as OfficeDay | null;
  if (!d) return <div className="ct-card lg:col-span-4" />;
  const enq = d.enquiries ?? {};
  const open = Object.values(enq).reduce((a, b) => a + Number(b), 0);
  return (
    <Card icon="admissions" title="Front office today" className="lg:col-span-4">
      <Link href="/dashboard/admissions" className="ct-row-link -mx-2 mt-3 block px-2 py-2.5">
        <div className="flex items-center gap-2.5">
          <Icon name="enquiry" size={16} className="text-[var(--ct-muted)]" />
          <span className="text-[14px]">Open enquiries</span>
          <span className={`ct-fig ml-auto text-[20px]${open ? "" : " is-zero"}`}>{num(open)}</span>
        </div>
        <div className="ct-split mt-2.5">
          {open > 0 && STAGES.map((s, i) => Number(enq[s.key] ?? 0) > 0 && (
            <i key={s.key} style={{ width: `${(Number(enq[s.key]) / open) * 100}%`, background: s.color, animationDelay: `${i * 60}ms` }} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {open > 0
            ? STAGES.map((s) => <span key={s.key} className="ct-meta inline-flex items-center gap-1.5"><i className="ct-dot" style={{ background: s.color }} />{s.label} {num(Number(enq[s.key] ?? 0))}</span>)
            : <span className="ct-meta">No enquiries waiting</span>}
          {d.follow_ups_due > 0 && <span className="ct-needs ml-auto">{plural(d.follow_ups_due, "call")} due</span>}
        </div>
      </Link>
      <div className="mt-1 border-t border-[var(--ct-line)]" />
      <Row href="/dashboard/front-desk" icon="visitor" label="Visitors" value={d.visitors_today}
        note={d.visitors_inside ? `${num(d.visitors_inside)} inside now` : undefined} />
      <Row href="/dashboard/id-card" icon="idcard" label="ID cards to print" value={d.id_cards_to_print} needs={d.id_cards_to_print > 0} />
      <Row href="/dashboard/students" icon="exams" label="Certificates this month" value={d.certificates_month} />
    </Card>
  );
}

function Row({ href, icon, label, value, note, needs }: { href: string; icon: IconName; label: string; value: number; note?: string; needs?: boolean }) {
  return (
    <Link href={href} className="ct-row-link -mx-2 flex items-center gap-2.5 px-2 py-2.5">
      <Icon name={icon} size={16} className="text-[var(--ct-muted)]" />
      <span className="text-[14px]">{label}</span>
      {needs && <span className="ct-needs" aria-label="needs attention" />}
      {note && <span className="ct-meta">{note}</span>}
      <span className={`ct-fig ml-auto text-[18px]${value ? "" : " is-zero"}`}>{num(value)}</span>
    </Link>
  );
}

// ---------------------------------------------------------------- today's work
async function WorkCard({ session, title }: { session: Session; title: string }) {
  const todo = await getTodo(session);
  return (
    <Card icon="pulse" title={title} className="lg:col-span-4">
      {todo.length === 0 ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-3 pt-4">
          <span className="ct-clear is-check"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden><path d="M4.5 10.5L8.25 14.25L15.5 6.5" /></svg></span>
          <div>
            <div className="text-[15px] font-semibold">All caught up</div>
            <div className="ct-meta mt-0.5">Nothing is waiting for you right now.</div>
          </div>
        </div>
      ) : (
        <ul className="mt-3">
          {todo.map((i) => (
            <li key={i.key}>
              <Link href={i.href} className="ct-row-link -mx-2 flex items-center gap-2.5 px-2 py-2.5">
                <Icon name={TODO_ICON[i.key] ?? "pulse"} size={16} className="text-[var(--ct-muted)]" />
                <span className="flex-1 text-[14px]">{TODO_LABEL[i.key] ?? i.key}</span>
                <span className="ct-fig text-[18px]">{num(i.count)}</span>
                <Icon name="chevron-right" size={14} className="text-[var(--ct-faint)]" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- attendance marked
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
    <Card icon="attendance" title="Attendance marked" href="/dashboard/attendance" className="lg:col-span-4">
      <div className="mt-4 flex items-baseline gap-2">
        <span className={`ct-fig text-[34px]${pct ? "" : " is-zero"}`}>{pct}%</span>
        <span className="ct-meta">{num(done)} of {plural(total, "section")}</span>
      </div>
      <div className={`ct-track mt-4${total && done === total ? " is-done" : ""}`}><i style={{ width: `${pct}%` }} /></div>
      <div className="ct-meta mt-auto pt-4">
        {sunday ? "Sunday: no attendance today" : done === total && total ? "Every section is marked" : `${num(total - done)} still to mark`}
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
    <Card icon="transport" title="Buses" href="/dashboard/transport" more="Live map" className="lg:col-span-4">
      <div className="mt-4 flex items-baseline gap-2">
        <span className={`ct-fig text-[34px]${f.running ? "" : " is-zero"}`}>{num(f.running)}</span>
        <span className="ct-meta">of {plural(f.buses, "bus", "buses")} on the road</span>
      </div>
      <div className="ct-units mt-4" role="img" aria-label={`${f.running} running, ${f.stale} without signal, ${idle} parked`}>
        {Array.from({ length: Math.min(f.buses, 40) }, (_, i) => (
          <i key={i} className={i < f.running - f.stale ? "on" : i < f.running ? "warn" : ""} />
        ))}
      </div>
      <div className="mt-auto flex items-center gap-4 pt-4">
        <span className="ct-meta">{num(f.riders)} riders</span>
        {f.stale > 0 ? <span className="ct-needs">{num(f.stale)} without signal</span> : <span className="ct-meta">{idle ? `${num(idle)} parked` : "All running"}</span>}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- this year
async function YearCard({ yearId, higherEd, t }: { yearId: number | null; higherEd: boolean; t: Awaited<ReturnType<typeof getT>>["t"] }) {
  const s = yearId ? await getOfficeStats(yearId) : null;
  const rows: { k: string; v: string; href: string; icon: IconName }[] = [
    { k: t("common.students"), v: num(s?.students ?? 0), href: "/dashboard/students", icon: "students" },
    ...(!higherEd ? [{ k: t("roles.staff"), v: num(s?.staff ?? 0), href: "/dashboard/staff", icon: "staff" as IconName }] : []),
    { k: t("nav.allotments"), v: num(s?.allotments ?? 0), href: "/dashboard/allotments", icon: "classes" },
    higherEd
      ? { k: t("marks.released"), v: `${num(s?.released ?? 0)}`, href: "/dashboard/marks", icon: "exams" }
      : { k: t("nav.reportCards"), v: "Print", href: "/dashboard/report-cards", icon: "exams" },
  ];
  return (
    <Card icon="institution" title="This year" className="lg:col-span-4">
      <ul className="mt-3">
        {rows.map((r) => (
          <li key={r.k}>
            <Link href={r.href} className="ct-row-link -mx-2 flex items-center gap-2.5 px-2 py-2.5">
              <Icon name={r.icon} size={16} className="text-[var(--ct-muted)]" />
              <span className="flex-1 text-[14px]">{r.k}</span>
              <span className={r.v === "Print" ? "text-[13px] font-medium text-[var(--ct-text-2)]" : "ct-fig text-[18px]"}>{r.v}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- notices and events
function DateTile({ iso }: { iso: string }) {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return (
    <span className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-[8px] border border-[var(--ct-line)] leading-none">
      <span className="text-[10px] font-semibold text-[var(--ct-muted)]">{new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(dt)}</span>
      <span className="ct-fig mt-0.5 text-[16px]">{dt.getUTCDate()}</span>
    </span>
  );
}

async function NoticesCard({ title }: { title: string }) {
  const notices = await getAnnouncements(4);
  return (
    <Card icon="announcements" title={title} href="/dashboard/announcements" more="All" className="lg:col-span-4">
      {notices.length === 0 ? (
        <div className="ct-meta mt-4">No notices yet. <Link href="/dashboard/announcements#new-notice" className="ct-link">Post the first one</Link></div>
      ) : (
        <ul className="mt-3">
          {notices.map((a) => (
            <li key={a.id}>
              <Link href="/dashboard/announcements" className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-2">
                <DateTile iso={a.published_at} />
                <span className="min-w-0 flex-1 truncate text-[14px]">{a.title}</span>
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
    <Card icon="calendar" title="Coming up" href="/dashboard/calendar" more="Calendar" className="lg:col-span-4">
      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-3 pt-4">
          <span className="ct-clear" style={{ background: "var(--ct-paper)", color: "var(--ct-text-2)" }}><Icon name="calendar" size={18} /></span>
          <div>
            <div className="text-[15px] font-semibold">Nothing coming up</div>
            <Link href="/dashboard/calendar" className="ct-meta ct-link mt-0.5 inline-block">Add an event</Link>
          </div>
        </div>
      ) : (
        <ul className="mt-3">
          {rows.map((e) => (
            <li key={e.id}>
              <Link href="/dashboard/calendar" className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-2">
                <DateTile iso={e.start_date} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px]">{e.title}</span>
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
