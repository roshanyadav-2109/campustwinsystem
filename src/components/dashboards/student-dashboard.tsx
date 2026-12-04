import { Suspense, cache } from "react";
import { getCurrentYear, getStudentCard, type Session } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { getStudentStanding } from "@/lib/data/analytics";
import { getRideSummaries } from "@/lib/data/transport";
import { getLatestReceipts } from "@/lib/data/fees";
import { createClient } from "@/lib/supabase/server";
import { untyped } from "@/lib/comms-db";
import { transportOn } from "@/lib/transport-on";
import { Btn, Card, Chip, Face, Metric } from "@/ui/parts";
import { ProfileMenu } from "@/components/dashboards/profile-menu";
import { TransportCard } from "@/components/transport/transport-card";
import { FamilySummary, DaysCard, MarksCard, DateTile } from "@/components/dashboards/family-parts";
import Link from "@/components/ui/hover-link";
import { NoticesCard } from "@/components/dashboards/family-notices";
import { getFamilyExtras, getFamilyEvents, getFamilyNotices, busLabels } from "@/components/dashboards/family-data";
import type { ReceiptData } from "@/components/fees/shared";

// The student's home: the same picture a parent sees, for themselves. Row security keeps every read to their own
// record. The figures stream in on their own, so the title and buttons never wait for them.
type Period = { period: number; label: string; start: string | null; end: string | null; subject: string | null; room?: string | null };
type StudentToday = { periods: Period[]; homework: { id: number; title: string; subject: string; due: string }[]; tests: { id: number; title: string; opens: string; closes: string | null }[] };

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const nowHM = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

export async function StudentDashboard({ session }: { session: Session }) {
  const studentId = session.studentId!;
  const he = !!session.school.higherEd;
  const m = session.school.modules ?? {};
  // a school shows fees to students only when it chooses to (parents pay); colleges always do
  const feesOn = !!m.fees && (he || !!m.student_fees);
  return (
    <div className="flex flex-col gap-5">
      <header className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="ct-h1">Home</h1>
        <div className="flex flex-wrap items-center gap-2">
          {/* from the live home: say where the admit card / hall ticket is, so nobody has to guess before exams */}
          {he ? <><Btn href="/dashboard/courses">My courses</Btn><Btn href="/dashboard/results">My results</Btn><Btn href="/dashboard/exam-timetable">Hall ticket</Btn></>
            : <><Btn href="/dashboard/progress">My progress</Btn><Btn href="/dashboard/report-cards">Report card</Btn><Btn href="/dashboard/exam-timetable">Admit card</Btn></>}
        </div>
      </header>

      {/* the one bold element: today's classes on a ruler with a crimson "now" line */}
      <Suspense fallback={<div className="ct-card h-[150px] w-full" />}><DayRuler /></Suspense>

      {/* who I am and my numbers, one wide card */}
      <section className="ct-card flex flex-col lg:flex-row">
        <div className="lg:w-[34%] lg:shrink-0 lg:border-r lg:border-[var(--ct-line)]"><MeCard name={session.fullName} studentId={studentId} he={he} /></div>
        <div className="min-w-0 flex-1"><Suspense fallback={<div className="h-[150px]" />}><Summary studentId={studentId} feesOn={feesOn} /></Suspense></div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-8"><Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Days studentId={studentId} /></Suspense></div>
        <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[200px] w-full" />}><ComingUp /></Suspense></div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-8"><Suspense fallback={<div className="ct-card h-[280px] w-full" />}><Marks studentId={studentId} he={he} /></Suspense></div>
        <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Notices /></Suspense></div>
      </div>

      <Suspense fallback={null}><BusCards studentId={studentId} /></Suspense>
    </div>
  );
}

// ---------------------------------------------------------------- me
async function MeCard({ name, studentId, he }: { name: string; studentId: number; he: boolean }) {
  const card = await getStudentCard(studentId);
  return (
    <div className="h-full p-6">
      <div className="flex items-start gap-4">
        <Face name={name} size={64} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[18px] font-bold text-[var(--ct-text)]">{name}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {card?.classSection && <Chip>{card.classSection}</Chip>}
            {card?.roll && <Chip>Roll {card.roll}</Chip>}
          </div>
          {card?.classTeacher && <div className="mt-3 text-[13px] text-[var(--ct-muted)]">{he ? "In-charge" : "Class teacher"}</div>}
          {card?.classTeacher && <div className="text-[14px] font-medium text-[var(--ct-text)]">{card.classTeacher}</div>}
        </div>
        <ProfileMenu promptLabel="Sign out of CampusTwin?" confirmLabel="Sign out" cancelLabel="Cancel" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- shared reads (one per request)
const readToday = cache(async (): Promise<StudentToday | null> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("student_today" as never);
  return data as StudentToday | null;
});
const extras = cache(async (studentId: number) => getFamilyExtras(studentId, (await getCurrentYear())?.id ?? null));

async function Summary({ studentId, feesOn }: { studentId: number; feesOn: boolean }) {
  const supabase = await createClient();
  const [x, t, inv, gw, receipts] = await Promise.all([
    extras(studentId),
    readToday(),
    feesOn ? untyped(supabase).schema("fees").from("fee_invoice").select("amount, paid_amount, due_date, status").eq("student_id", studentId).in("status", ["due", "part"]).then((r: { data: unknown }) => r.data) : Promise.resolve(null),
    feesOn ? supabase.rpc("online_payment_available" as never).then((r) => r.data) : Promise.resolve(null),
    feesOn ? getLatestReceipts([studentId]).catch(() => ({})) : Promise.resolve({}),
  ]);
  const open = (inv ?? []) as { amount: number; paid_amount: number; due_date: string | null }[];
  const due = open.reduce((n, i) => n + Number(i.amount) - Number(i.paid_amount), 0);
  const next = open.map((i) => i.due_date).filter((d): d is string => !!d).sort()[0] ?? null;
  const receipt = (receipts as Record<number, ReceiptData>)[studentId] ?? null;
  return (
    <FamilySummary today={todayIST()} attPct={x.attPct} attPresent={x.attPresent} attTotal={x.attTotal} attHref="/dashboard/attendance"
      fee={feesOn ? { due, next, href: "/dashboard/fees", online: !!((gw ?? []) as unknown[])[0], receipt } : null}
      homeworkDue={t?.homework.length ?? 0} homeworkHref="/dashboard/homework"
      result={{ avg: x.avg, band: x.band, exam: x.exam, href: "/dashboard/progress" }} />
  );
}

// The school day as a ruler: each class a block sized by its length, done ones quiet, the running one crimson,
// and a crimson line at the current time. On phones it becomes a short list (the ruler would be too thin).
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
async function DayRuler() {
  const d = await readToday();
  const periods = (d?.periods ?? []).filter((p) => p.start && p.end);
  const t = nowHM();
  const now = periods.find((p) => p.start! <= t && t < p.end!) ?? null;
  const next = periods.find((p) => p.start! > t) ?? null;
  const dayName = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" }).format(new Date());
  if (!periods.length) {
    return <Card title={`Today, ${dayName}`} href="/dashboard/schedule" className="w-full"><div className="text-[14px] text-[var(--ct-muted)]">No classes today</div></Card>;
  }
  const a = toMin(periods[0].start!), b = toMin(periods[periods.length - 1].end!), span = Math.max(1, b - a);
  const pos = (hm: string) => ((toMin(hm) - a) / span) * 100;
  const tm = toMin(t), live = tm >= a && tm <= b;
  return (
    <Card title={`Today, ${dayName}`} href="/dashboard/schedule" className="w-full"
      meta={now ? `Now ${now.subject ?? "Free"}${now.end ? ` until ${now.end}` : ""}` : next ? `Next ${next.subject ?? "Free"} at ${next.start}` : "Classes are over"}>
      <div className="ct-ruler hidden sm:block" role="list" aria-label="Today's classes">
        {periods.map((p) => {
          const state = p === now ? "now" : p.end! <= t ? "done" : "later";
          return (
            <div key={p.period} role="listitem" className={`ct-ruler-block is-${state}`} style={{ left: `${pos(p.start!)}%`, width: `calc(${pos(p.end!) - pos(p.start!)}% - 4px)` }}
              title={`${p.start}–${p.end} ${p.subject ?? "Free"}${p.room ? ` ${p.room}` : ""}`}>
              <span className="ct-ruler-subj">{p.subject ?? "Free"}</span>
              <span className="ct-ruler-time">{p.start}</span>
            </div>
          );
        })}
        {live && <i className="ct-ruler-now" style={{ left: `${((tm - a) / span) * 100}%` }} aria-hidden />}
      </div>
      <div className="mt-1 flex justify-between text-[12px] tabular-nums text-[var(--ct-muted)] max-sm:hidden"><span>{periods[0].start}</span><span>{periods[periods.length - 1].end}</span></div>
      <ul className="flex flex-col gap-1 sm:hidden">
        {periods.map((p) => (
          <li key={p.period} className={`flex items-center gap-3 rounded-[8px] px-3 py-2 ${p === now ? "bg-[var(--ct-crimson)] text-white" : ""}`}>
            <span className={`w-12 shrink-0 text-[13px] tabular-nums ${p === now ? "" : "text-[var(--ct-muted)]"}`}>{p.start}</span>
            <span className={`min-w-0 flex-1 truncate text-[14px] font-medium ${p !== now && p.end! <= t ? "text-[var(--ct-muted)]" : ""}`}>{p.subject ?? "Free"}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// Homework due, online tests and school events in one list, soonest first (fewer half-empty boxes).
async function ComingUp() {
  const [d, events] = await Promise.all([readToday(), getFamilyEvents()]);
  const items = [
    ...(d?.homework ?? []).map((h) => ({ key: `h${h.id}`, date: h.due, title: h.title, kind: `Homework, ${h.subject}`, href: "/dashboard/homework" })),
    ...(d?.tests ?? []).map((x) => ({ key: `t${x.id}`, date: x.opens.slice(0, 10), title: x.title, kind: "Online test", href: "/dashboard/tests" })),
    ...events.map((e) => ({ key: `e${e.id}`, date: e.date, title: e.title, kind: e.type ? e.type[0].toUpperCase() + e.type.slice(1) : "Event", href: "/dashboard/calendar" })),
  ].filter((x) => x.date.slice(0, 10) >= todayIST()).sort((x, y) => x.date.localeCompare(y.date)).slice(0, 6); // only what is ahead
  return (
    <Card title="Coming up" href="/dashboard/calendar" className="w-full">
      {items.length === 0 ? <div className="text-[14px] text-[var(--ct-muted)]">Nothing coming up</div> : (
        <ul className="-my-1 flex flex-col gap-1">
          {items.map((it) => (
            <li key={it.key}>
              <Link prefetch={false} href={it.href} className="ct-row-link -mx-2 flex items-center gap-3 px-2 py-1.5">
                <DateTile iso={it.date} hue="var(--ct-crimson)" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-[var(--ct-text)]">{it.title}</span>
                  <span className="block truncate text-[12px] text-[var(--ct-muted)]">{it.kind}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
async function Notices() {
  return <NoticesCard items={await getFamilyNotices()} />;
}

async function Days({ studentId }: { studentId: number }) {
  return <DaysCard days={(await extras(studentId)).days} href="/dashboard/attendance" />;
}


async function Marks({ studentId, he }: { studentId: number; he: boolean }) {
  const year = await getCurrentYear();
  const [x, standing] = await Promise.all([extras(studentId), year ? getStudentStanding(studentId, year.id) : Promise.resolve(null)]);
  const pct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 10) / 10}%`);
  return (
    <MarksCard marks={x.marks} exam={x.exam} href={he ? "/dashboard/results" : "/dashboard/progress"}
      top={standing ? (
        <div className="ct-metrics mb-5">
          <Metric label="Average" value={pct(standing.studentAvg)} kind="neutral" />
          <Metric label="Section rank" value={standing.sectionRank ? `${standing.sectionRank}/${standing.sectionSize}` : "—"} kind="neutral" />
          <Metric label={he ? "Year rank" : "Class rank"} value={standing.classRank ? `${standing.classRank}/${standing.classSize}` : "—"} kind="neutral" />
        </div>
      ) : undefined} />
  );
}

// The pupil's bus, live. A pupil who does not ride a bus sees nothing here.
async function BusCards({ studentId }: { studentId: number }) {
  if (!(await transportOn())) return null;
  const rides = await getRideSummaries([studentId]);
  if (!rides.length) return null;
  const { t } = await getDashT();
  const labels = busLabels(t);
  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {rides.map((ride) => (
        <div key={ride.studentId} className="min-w-0 lg:col-span-6">
          <TransportCard serverNow={new Date().toISOString()} ride={ride} labels={labels} />
        </div>
      ))}
    </div>
  );
}

