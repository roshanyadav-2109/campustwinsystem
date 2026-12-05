import { Suspense, cache } from "react";
import { cookies, headers } from "next/headers";
import { getCurrentYear, getStudentCard, type Session } from "@/lib/session";
import { getDashT } from "@/i18n/server";
import { getStudentStanding } from "@/lib/data/analytics";
import { getRideSummaries } from "@/lib/data/transport";
import { getLatestReceipts } from "@/lib/data/fees";
import { createClient } from "@/lib/supabase/server";
import { untyped } from "@/lib/comms-db";
import { transportOn } from "@/lib/transport-on";
import { Btn, Card, Face, Kv, Metric } from "@/ui/parts";
import type { TwinItem } from "@/components/attendance/twin-insight";
import { Qr, type FamilyCard } from "@/components/students/digital-id-card";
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
  // design-time only: the School / College switcher in the top bar previews the other kind of institution (owner, 5 Dec)
  const preview = process.env.NODE_ENV !== "production" ? (await cookies()).get("ct-design-kind")?.value : undefined;
  const he = preview === "college" ? true : preview === "school" ? false : !!session.school.higherEd;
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

      {/* who I am beside today's classes (the ruler: a crimson "now" line); then the summary, full width, with Twin */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <section className="ct-card ct-me-wash relative flex lg:col-span-4"><MeCard name={session.fullName} studentId={studentId} he={he} /></section>
        <div className="flex min-w-0 lg:col-span-8"><Suspense fallback={<div className="ct-card h-[150px] w-full" />}><DayRuler /></Suspense></div>
      </div>
      <Suspense fallback={<div className="ct-card h-[150px] w-full" />}><Summary studentId={studentId} feesOn={feesOn} /></Suspense>

      {/* two columns: attendance and marks on the left; what is ahead, the bus and notices on the right (owner: no
          half-empty boxes, no lone card on a row) */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-8">
          <Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Days studentId={studentId} /></Suspense>
          <Suspense fallback={<div className="ct-card h-[280px] w-full" />}><Marks studentId={studentId} he={he} /></Suspense>
        </div>
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-4">
          <Suspense fallback={null}><ComingUp /></Suspense>
          <Suspense fallback={null}><BusCards studentId={studentId} /></Suspense>
          <Suspense fallback={<div className="ct-card h-[200px] w-full" />}><Notices /></Suspense>
        </div>
      </div>
    </div>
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
  const verify = mine?.id_card ? `https://verify.${process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org"}/verify/${mine.id_card.token}`
    : host ? `${host.startsWith("localhost") || host.includes(".localhost") ? "http" : "https"}://${host}/dashboard/id-card` : null;
  const phone = mine?.guardians.find((g) => g.phone)?.phone ?? mine?.profile?.emergency_phone ?? null;
  return (
    <div className="h-full w-full px-6 py-5">
      <div className="flex items-start gap-4">
        <Face name={name} size={72} />
        <div className="min-w-0 flex-1">
          <div className="pr-16 text-[18px] font-bold leading-6 text-[var(--ct-text)]">{name}</div>
          <div className="mt-1.5 flex flex-col gap-0.5 pr-14 text-[14px]">
            {card?.classSection && <Kv k={he ? "Batch" : "Class"} v={card.classSection} />}
            {card?.roll != null && <Kv k="Roll" v={card.roll} />}
            {mine?.admission_no && <Kv k={he ? "Enrolment no" : "Adm no"} v={mine.admission_no} />}
            {phone && <Kv k="Phone" v={phone} />}
          </div>
        </div>
      </div>
      {/* the address gets the card's full width under the photo row */}
      {mine?.profile?.address && <div className="mt-3 text-[14px] leading-5"><span className="text-[var(--ct-muted)]">Address: </span><span className="text-[var(--ct-text)]">{mine.profile.address}</span></div>}
      {verify && (
        <Link prefetch={false} href="/dashboard/id-card" className="ct-me-qr" aria-label="Open my ID card" title="Scan to check this ID card">
          <Qr data={verify} size={56} bare ink="#000000" />
        </Link>
      )}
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
  const year = await getCurrentYear();
  const [standing, { data: minRow }] = await Promise.all([
    year ? getStudentStanding(studentId, year.id).catch(() => null) : Promise.resolve(null),
    supabase.from("school").select("attendance_minimum" as "id").maybeSingle(),
  ]);
  const minimum = Number((minRow as unknown as { attendance_minimum?: number } | null)?.attendance_minimum ?? 75) || 75;
  const insights = studentInsights({ x, minimum, standing, homework: t?.homework ?? [] });
  return (
    <FamilySummary insights={insights} minimum={minimum} detailHref="/dashboard/progress" today={todayIST()} attPct={x.attPct} attPresent={x.attPresent} attTotal={x.attTotal} attHref="/dashboard/attendance"
      fee={feesOn ? { due, next, href: "/dashboard/fees", online: !!((gw ?? []) as unknown[])[0], receipt } : null}
      homeworkDue={t?.homework.length ?? 0} homeworkHref="/dashboard/homework"
      result={{ avg: x.avg, band: x.band, exam: x.exam, href: "/dashboard/progress" }} />
  );
}

// Twin insight for the student (worked out from their own record, shown as Twin), most useful first.
const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
function studentInsights({ x, minimum, standing, homework }: {
  x: Awaited<ReturnType<typeof getFamilyExtras>>; minimum: number;
  standing: { studentAvg: number | null; sectionRank: number | null; sectionSize: number | null; classRank: number | null; classSize: number | null } | null;
  homework: { title: string; subject: string; due: string }[];
}): TwinItem[] {
  const out: TwinItem[] = [];
  const P = x.attPresent, T = x.attTotal;
  if (T >= 5) {
    const pct = (P / T) * 100;
    if (pct < minimum) {
      const need = Math.max(1, Math.ceil((minimum * T - 100 * P) / (100 - minimum)));
      out.push({ key: "att-low", text: `Your attendance is ${Math.round(pct)}%, below the ${minimum}% you need. Come in for the next ${need} school ${need === 1 ? "day" : "days"} without a break to get back above it.` });
    } else {
      const spare = Math.floor((100 * P) / minimum - T);
      out.push({ key: "att-ok", text: spare > 0
        ? `You are at ${Math.round(pct)}% attendance, ${P} of ${T} days. You can miss ${spare} more ${spare === 1 ? "day" : "days"} and still stay above the ${minimum}% minimum, but every day in class counts.`
        : `You are at ${Math.round(pct)}%, right at the ${minimum}% minimum. One absence takes you below it, so try not to miss a day.` });
    }
  }
  // present days in a row, newest last
  let run = 0;
  for (let i = x.days.length - 1; i >= 0; i--) { const s = x.days[i].status; if (s === "holiday") continue; if (s === "present" || s === "late") run++; else break; }
  if (run >= 5) out.push({ key: "streak", text: `You have been in class ${run} school days in a row. Keep the run going.` });
  const ms = [...x.marks].sort((a, b) => a.pct - b.pct);
  if (ms.length >= 3 && x.avg != null) {
    const lo = ms[0], hi = ms[ms.length - 1];
    if (x.avg - lo.pct >= 3) out.push({ key: "weak", text: `${lo.subject} is your lowest at ${lo.pct}%, ${x.avg - lo.pct} points under your average of ${x.avg}%. A little extra time there lifts your overall result the most.` });
    out.push({ key: "strong", text: `${hi.subject} is your strongest subject at ${hi.pct}% in ${x.exam ?? "the last exam"}. Well done.` });
  }
  if (x.avg != null && x.prevAvg != null && x.prevExam) {
    const d = x.avg - x.prevAvg;
    if (d !== 0) out.push({ key: "trend", text: d > 0
      ? `Your average went up ${d} points, from ${x.prevAvg}% in ${x.prevExam} to ${x.avg}% in ${x.exam}. Your effort is showing.`
      : `Your average dipped ${-d} points, from ${x.prevAvg}% in ${x.prevExam} to ${x.avg}% in ${x.exam}. Look at the subjects that dropped and ask your teacher for help.` });
  }
  if (standing?.sectionRank && standing.sectionSize) {
    out.push({ key: "rank", text: `You are ${ordinal(standing.sectionRank)} of ${standing.sectionSize} in your section${standing.classRank && standing.classSize ? ` and ${ordinal(standing.classRank)} of ${standing.classSize} in your class` : ""}.` });
  }
  if (homework.length) {
    const h = [...homework].sort((a, b) => a.due.localeCompare(b.due))[0];
    out.push({ key: "hw", text: `You have ${homework.length} homework due. The first is ${h.subject}, "${h.title}", due ${h.due.slice(0, 10)}.` });
  }
  // the most pressing first: below the minimum, a dip, homework; then the rest
  const rankOf = (k: string) => ["att-low", "trend", "hw", "weak", "att-ok", "streak", "rank", "strong"].indexOf(k);
  return out.sort((a, b) => rankOf(a.key) - rankOf(b.key));
}

// The school day as a ruler: each class a block sized by its length, done ones quiet, the running one crimson,
// and a crimson line at the current time. On phones it becomes a short list (the ruler would be too thin).
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
async function DayRuler() {
  const d = await readToday();
  const periods = (d?.periods ?? []).filter((p) => p.start && p.end);
  const t = nowHM();
  const now = periods.find((p) => p.start! <= t && t < p.end!) ?? null;
  const dayName = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" }).format(new Date());
  if (!periods.length) {
    return <Card title={`Today, ${dayName}`} href="/dashboard/schedule" className="w-full"><div className="text-[14px] text-[var(--ct-muted)]">No classes today</div></Card>;
  }
  const a = toMin(periods[0].start!), b = toMin(periods[periods.length - 1].end!), span = Math.max(1, b - a);
  const pos = (hm: string) => ((toMin(hm) - a) / span) * 100;
  const tm = toMin(t), live = tm >= a && tm <= b;
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const hours: string[] = []; for (let m = Math.ceil(a / 60) * 60; m <= b; m += 60) hours.push(hm(m));
  const gaps = periods.slice(1).map((p, k) => ({ from: periods[k].end!, to: p.start! })).filter((g) => toMin(g.to) - toMin(g.from) >= 5);
  return (
    <Card title={`Today, ${dayName}`} href="/dashboard/schedule" className="w-full"
    >
      {/* the day on a time axis: hour marks, classes in one blue by state (done, now, later), breaks labelled,
          a crimson line at the current time (owner, 5 Dec: redesign; one hue, no grey boxes) */}
      <div className="ct-day hidden sm:block">
        <div className="ct-day-axis" aria-hidden>
          {hours.map((h) => <span key={h} style={{ left: `${pos(h)}%` }}>{h}</span>)}
          {live && <b className="ct-day-nowtag" style={{ left: `${((tm - a) / span) * 100}%` }}>{t}</b>}
        </div>
        <div className="ct-day-track" role="list" aria-label="Today's classes">
          {hours.map((h) => <i key={h} className="ct-day-grid" style={{ left: `${pos(h)}%` }} aria-hidden />)}
          {gaps.map((g) => (
            <div key={g.from} className="ct-day-gap" style={{ left: `${pos(g.from)}%`, width: `${pos(g.to) - pos(g.from)}%` }} aria-hidden>
              {toMin(g.to) - toMin(g.from) >= 15 && <span>Break</span>}
            </div>
          ))}
          {periods.map((p) => {
            const state = p === now ? "now" : p.end! <= t ? "done" : "later";
            return (
              <div key={p.period} role="listitem" className={`ct-day-class is-${state}`} style={{ left: `${pos(p.start!)}%`, width: `calc(${pos(p.end!) - pos(p.start!)}% - 6px)` }}
                title={`${p.start}–${p.end} ${p.subject ?? "Free"}${p.room ? ` ${p.room}` : ""}`}>
                <span className="ct-day-subj">{p.subject ?? "Free"}</span>
                <span className="ct-day-time">{p.start}–{p.end}</span>
              </div>
            );
          })}
          {live && <i className="ct-day-now" style={{ left: `${((tm - a) / span) * 100}%` }} aria-hidden />}
        </div>
      </div>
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
  if (!items.length) return null; // nothing ahead: no empty box
  return (
    <Card title="Coming up" href="/dashboard/calendar" className="w-full">
      {(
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
    <div className="flex flex-col gap-5">
      {rides.map((ride) => (
        <div key={ride.studentId} className="min-w-0">
          <TransportCard serverNow={new Date().toISOString()} ride={ride} labels={labels} />
        </div>
      ))}
    </div>
  );
}

