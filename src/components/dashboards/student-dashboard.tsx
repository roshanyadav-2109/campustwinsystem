import { Suspense, cache } from "react";
import { headers } from "next/headers";
import { getCurrentYear, getStudentCard, type Session } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { getStudentStanding } from "@/lib/data/analytics";
import { getRideSummaries } from "@/lib/data/transport";
import { getFamilySummary } from "@/lib/data/fees-family";
import { createClient } from "@/lib/supabase/server";
import { transportOn } from "@/lib/transport-on";
import { StudentHomeFrame, MeView, DayView, ComingUpView, MarksTop, studentInsights, type Period } from "@/components/dashboards/student-home-views";
import type { FamilyCard } from "@/components/students/digital-id-card";
import { TransportCard } from "@/components/transport/transport-card";
import { FamilySummary, DaysCard, MarksCard } from "@/components/dashboards/family-parts";
import { NoticesCard } from "@/components/dashboards/family-notices";
import { getFamilyExtras, getFamilyEvents, getFamilyNotices, busLabels } from "@/components/dashboards/family-data";
import type { ReceiptData } from "@/components/fees/shared";
import { StudentHome } from "@/components/dashboards/student/student-home";

// The student's home: the same picture a parent sees, for themselves. Row security keeps every read to their own
// record. The figures stream in on their own, so the title and buttons never wait for them.
type StudentToday = { periods: Period[]; homework: { id: number; title: string; subject: string; due: string }[]; tests: { id: number; title: string; opens: string; closes: string | null }[] };

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const nowHM = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

// On a computer the student gets the approved Overview (student/student-home.tsx, 24 Dec); phones keep the home below until
// their own design is made. Chosen here, not with CSS, so only one of the two is read from the database and sent.
export async function StudentDashboard({ session }: { session: Session }) {
  const phone = /Mobi/i.test((await headers()).get("user-agent") ?? "");
  return phone ? <PhoneHome session={session} /> : <StudentHome session={session} />;
}

async function PhoneHome({ session }: { session: Session }) {
  const studentId = session.studentId!;
  const he = !!session.school.higherEd; // the dev-only School / College switcher sets this through the session
  const m = session.school.modules ?? {};
  // a school shows fees to students only when it chooses to (parents pay); colleges always do
  const feesOn = !!m.fees && (he || !!m.student_fees);
  return (
    <StudentHomeFrame he={he}
      me={<MeCard name={session.fullName} studentId={studentId} he={he} />}
      day={<Suspense fallback={<div className="ct-card h-[150px] w-full" />}><DayRuler /></Suspense>}
      summary={<Suspense fallback={<div className="ct-card h-[150px] w-full" />}><Summary studentId={studentId} feesOn={feesOn} /></Suspense>}
      days={<Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Days studentId={studentId} /></Suspense>}
      marks={<Suspense fallback={<div className="ct-card h-[280px] w-full" />}><Marks studentId={studentId} he={he} /></Suspense>}
      comingUp={<Suspense fallback={null}><ComingUp /></Suspense>}
      bus={<Suspense fallback={null}><BusCards studentId={studentId} /></Suspense>}
      notices={<Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Notices /></Suspense>} />
  );
}

// ---------------------------------------------------------------- me
async function MeCard({ name, studentId, he }: { name: string; studentId: number; he: boolean }) {
  // ID-card style (owner, 5 Dec): who I am on a light-blue card, with the same QR as the digital ID card to scan
  const supabase = await createClient();
  const [card, { data: fam }] = await Promise.all([getStudentCard(studentId), supabase.rpc("my_family_cards" as never)]);
  const mine = ((fam ?? []) as unknown as { student_id: number; card: FamilyCard }[]).find((x) => x.student_id === studentId)?.card ?? null;
  // the issued card's verification code; until a card is issued, the QR opens the student's own ID card page
  const host = (await headers()).get("host") ?? "";
  const verify = mine?.id_card ? `https://verify${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/${mine.id_card.token}`
    : host ? `${host.startsWith("localhost") || host.includes(".localhost") ? "http" : "https"}://${host}/dashboard/id-card` : null;
  const phone = mine?.guardians.find((g) => g.phone)?.phone ?? mine?.profile?.emergency_phone ?? null;
  return <MeView name={name} he={he} gender={card?.gender ?? mine?.gender ?? null} classSection={card?.classSection ?? null} roll={card?.roll ?? null} admissionNo={mine?.admission_no ?? null}
    phone={phone} address={mine?.profile?.address || null} verify={verify} />;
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
  // fees through the family functions (0865): CampusTwin's own fees, or Finance once the school is cut over
  const [x, t, summary, gw] = await Promise.all([
    extras(studentId),
    readToday(),
    feesOn ? getFamilySummary([studentId]).then((m) => m[studentId] ?? null).catch(() => null) : Promise.resolve(null),
    feesOn ? supabase.rpc("online_payment_available" as never).then((r) => r.data) : Promise.resolve(null),
  ]);
  const due = summary?.due ?? 0;
  const next = summary?.nextDue ?? null;
  const receipt: ReceiptData | null = summary?.latestReceipt ?? null;
  const year = await getCurrentYear();
  const [standing, { data: minRow }] = await Promise.all([
    year ? getStudentStanding(studentId, year.id).catch(() => null) : Promise.resolve(null),
    supabase.from("school").select("attendance_minimum" as "id").maybeSingle(),
  ]);
  const minimum = Number((minRow as unknown as { attendance_minimum?: number } | null)?.attendance_minimum ?? 75) || 75;
  const insights = studentInsights({ x, minimum, standing, homework: t?.homework ?? [], tests: (t?.tests ?? []).map((q) => ({ title: q.title, date: q.opens.slice(0, 10) })) });
  return (
    <FamilySummary insights={insights} minimum={minimum} detailHref="/dashboard/progress" today={todayIST()} attPct={x.attPct} attPresent={x.attPresent} attTotal={x.attTotal} attHref="/dashboard/attendance"
      fee={feesOn ? { due, next, href: "/dashboard/fees", online: !!((gw ?? []) as unknown[])[0], receipt } : null}
      homeworkDue={t?.homework.length ?? 0} homeworkHref="/dashboard/homework"
      result={{ avg: x.avg, band: x.band, exam: x.exam, href: "/dashboard/progress" }} />
  );
}


// The school day as a ruler: each class a block sized by its length, done ones quiet, the running one crimson,
// and a crimson line at the current time. On phones it becomes a short list (the ruler would be too thin).
async function DayRuler() {
  const d = await readToday();
  const dayName = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" }).format(new Date());
  return <DayView periods={d?.periods ?? []} t={nowHM()} dayName={dayName} />;
}

// Homework due, online tests and school events in one list, soonest first (fewer half-empty boxes).
async function ComingUp() {
  const [d, events] = await Promise.all([readToday(), getFamilyEvents()]);
  const items = [
    ...(d?.homework ?? []).map((h) => ({ key: `h${h.id}`, date: h.due, title: h.title, kind: `${h.subject} homework`, href: "/dashboard/homework" })),
    ...(d?.tests ?? []).map((x) => ({ key: `t${x.id}`, date: x.opens.slice(0, 10), title: x.title, kind: "Online test", href: "/dashboard/tests" })),
    ...events.map((e) => ({ key: `e${e.id}`, date: e.date, title: e.title, kind: e.type ? e.type[0].toUpperCase() + e.type.slice(1) : "Event", href: "/dashboard/calendar" })),
  ].filter((x) => x.date.slice(0, 10) >= todayIST()).sort((x, y) => x.date.localeCompare(y.date)).slice(0, 6); // only what is ahead
  return <ComingUpView items={items} />;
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
  return <MarksCard marks={x.marks} exam={x.exam} href={he ? "/dashboard/results" : "/dashboard/progress"} top={standing ? <MarksTop he={he} standing={standing} grade={x.band} prevAvg={x.prevAvg} /> : undefined} />;
}

// The pupil's bus, live. A pupil who does not ride a bus sees nothing here.
async function BusCards({ studentId }: { studentId: number }) {
  if (!(await transportOn())) return null;
  const rides = await getRideSummaries([studentId]);
  if (!rides.length) return null;
  const { t } = await getDashT();
  const labels = busLabels(t);
  return (
    <div className="flex flex-col gap-5">
      {rides.map((ride) => (
        <div key={ride.studentId} className="min-w-0">
          <TransportCard serverNow={new Date().toISOString()} ride={ride} labels={labels} />
        </div>
      ))}
    </div>
  );
}

