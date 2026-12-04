import { Suspense, cache } from "react";
import { getCurrentYear, getStudentCard, type Session } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { getStudentStanding } from "@/lib/data/analytics";
import { getRideSummaries } from "@/lib/data/transport";
import { getLatestReceipts } from "@/lib/data/fees";
import { createClient } from "@/lib/supabase/server";
import { untyped } from "@/lib/comms-db";
import { transportOn } from "@/lib/transport-on";
import { Btn, Card, Chip, Face, Metric, RowBlock, CAT } from "@/ui/parts";
import { ProfileMenu } from "@/components/dashboards/profile-menu";
import { TransportCard } from "@/components/transport/transport-card";
import { FamilySummary, DaysCard, EventsCard, HomeworkCard, MarksCard } from "@/components/dashboards/family-parts";
import { NoticesCard } from "@/components/dashboards/family-notices";
import { getFamilyExtras, getFamilyEvents, getFamilyNotices, busLabels } from "@/components/dashboards/family-data";
import type { ReceiptData } from "@/components/fees/shared";

// The student's home: the same picture a parent sees, for themselves. Row security keeps every read to their own
// record. The figures stream in on their own, so the title and buttons never wait for them.
type Period = { period: number; label: string; start: string | null; end: string | null; subject: string | null; room?: string | null };
type StudentToday = { periods: Period[]; homework: { id: number; title: string; subject: string; due: string }[]; tests: { id: number; title: string; opens: string; closes: string | null }[] };

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const nowHM = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const whenIST = (iso: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.hour}:${p.minute} ${String(p.dayPeriod ?? "").toLowerCase()}`.trim();
};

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
          {he ? <><Btn href="/dashboard/courses">My courses</Btn><Btn href="/dashboard/results">My results</Btn></>
            : <><Btn href="/dashboard/progress">My progress</Btn><Btn href="/dashboard/report-cards">Report card</Btn></>}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-4"><MeCard name={session.fullName} studentId={studentId} he={he} /></div>
        <div className="flex lg:col-span-8"><Suspense fallback={<div className="ct-card h-[150px] w-full" />}><Summary studentId={studentId} feesOn={feesOn} /></Suspense></div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-8"><Suspense fallback={<div className="ct-card h-[200px] w-full" />}><TodayCard /></Suspense></div>
        <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Events /></Suspense></div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex lg:col-span-8"><Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Days studentId={studentId} /></Suspense></div>
        <div className="flex lg:col-span-4"><Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Notices /></Suspense></div>
      </div>

      <Suspense fallback={<div className="ct-card h-[280px] w-full" />}><Work studentId={studentId} he={he} /></Suspense>

      <Suspense fallback={null}><BusCards studentId={studentId} /></Suspense>
    </div>
  );
}

// ---------------------------------------------------------------- me
async function MeCard({ name, studentId, he }: { name: string; studentId: number; he: boolean }) {
  const card = await getStudentCard(studentId);
  const gender = card?.gender ? card.gender[0].toUpperCase() + card.gender.slice(1) : "—";
  const rows: [string, React.ReactNode][] = [
    ["Roll", card?.roll ?? "—"],
    [he ? "Programme" : "Class", card?.classSection ?? "—"],
    ["Gender", gender],
    [he ? "In-charge" : "Class teacher", card?.classTeacher ?? "—"],
  ];
  return (
    <Card className="w-full">
      <div className="flex items-center gap-4">
        <Face name={name} size={56} />
        <div className="min-w-0 flex-1 truncate text-[16px] font-bold text-[var(--ct-text)]">{name}</div>
        <ProfileMenu promptLabel="Sign out of CampusTwin?" confirmLabel="Sign out" cancelLabel="Cancel" />
      </div>
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-[14px]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-[var(--ct-muted)]">{label}</dt>
            <dd className="min-w-0 truncate tabular-nums text-[var(--ct-text)]">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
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

// Today's periods as small blocks (the one running now is tinted) and the online tests opening this week.
async function TodayCard() {
  const d = await readToday();
  const periods = d?.periods ?? [];
  const tests = d?.tests ?? [];
  const t = nowHM();
  const now = periods.find((p) => p.start && p.end && p.start <= t && t < p.end) ?? null;
  const next = periods.find((p) => p.start && p.start > t) ?? null;
  const hue = CAT[0];
  return (
    <Card title="Today" href="/dashboard/schedule" className="w-full">
      {periods.length === 0 ? <div className="ct-meta">No classes today</div> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {periods.map((p) => {
            const on = p === now;
            return (
              <div key={p.period} className="min-w-0 rounded-[8px] px-3 py-2.5" style={{ background: on ? `color-mix(in srgb, ${hue} 14%, white)` : "var(--ct-sunk)" }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] tabular-nums text-[var(--ct-muted)]">{p.start ?? p.label}</span>
                  {on ? <Chip tone="link">Now</Chip> : p === next ? <Chip>Next</Chip> : null}
                </div>
                <div className="mt-1 truncate text-[14px] font-medium text-[var(--ct-text)]">{p.subject ?? "Free"}</div>
                {p.room && <div className="ct-meta truncate">{p.room}</div>}
              </div>
            );
          })}
        </div>
      )}
      {tests.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-1 text-[16px] font-medium text-[var(--ct-text)]">Online tests</h3>
          {tests.map((x) => (
            <RowBlock key={x.id} name={x.title} face={false} href="/dashboard/tests" aside={<span className="ct-meta">{whenIST(x.opens)}</span>} />
          ))}
        </div>
      )}
    </Card>
  );
}

async function Events() {
  return <EventsCard events={await getFamilyEvents()} />;
}
async function Notices() {
  return <NoticesCard items={await getFamilyNotices()} />;
}

async function Days({ studentId }: { studentId: number }) {
  return <DaysCard days={(await extras(studentId)).days} href="/dashboard/attendance" />;
}

// Homework and marks side by side on desktop, one under the other on phones.
async function Work({ studentId, he }: { studentId: number; he: boolean }) {
  const year = await getCurrentYear();
  const [x, t, standing] = await Promise.all([
    extras(studentId),
    readToday(),
    year ? getStudentStanding(studentId, year.id) : Promise.resolve(null),
  ]);
  const today = todayIST();
  const pct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 10) / 10}%`);
  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div className="flex lg:col-span-6">
        <HomeworkCard today={today} href="/dashboard/homework"
            items={(t?.homework ?? []).map((h) => ({ ...h, done: false }))} />
        </div>
        <div className="flex lg:col-span-6">
          <MarksCard marks={x.marks} exam={x.exam} href={he ? "/dashboard/results" : "/dashboard/progress"}
            top={standing ? (
              <div className="ct-metrics mb-5">
                <Metric label="Average" value={pct(standing.studentAvg)} zero={standing.studentAvg == null} />
                <Metric label="Section rank" value={standing.sectionRank ? `${standing.sectionRank}/${standing.sectionSize}` : "—"} note={`Section ${pct(standing.sectionAvg)}`} />
                <Metric label={he ? "Year rank" : "Class rank"} value={standing.classRank ? `${standing.classRank}/${standing.classSize}` : "—"} note={`${he ? "Year" : "Class"} ${pct(standing.classAvg)}`} />
              </div>
            ) : undefined} />
      </div>
    </div>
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

