// The student home's cards as plain views: data in, markup out (no database, no session). The live home
// (student-dashboard.tsx) feeds them real reads; the design page (/design/student) feeds them sample data, so the
// owner can design both school and college homes without the live backend (owner, 5 Dec).
import Link from "@/components/ui/hover-link";
import { Btn, Card, Face, Kv, Metric } from "@/ui/parts";
import { DateTile } from "@/components/dashboards/family-parts";
import { Qr } from "@/components/students/digital-id-card";
import type { TwinItem } from "@/components/attendance/twin-insight";
import type { FamilyExtras } from "@/components/dashboards/family-data";

export type Period = { period: number; label: string; start: string | null; end: string | null; subject: string | null; room?: string | null };
export type ComingItem = { key: string; date: string; title: string; kind: string; href: string };
export type Standing = { studentAvg: number | null; sectionRank: number | null; sectionSize: number | null; classRank: number | null; classSize: number | null };

const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };

// ---------------------------------------------------------------- the page layout
export function StudentHomeFrame({ he, me, day, summary, days, marks, comingUp, bus, notices }: {
  he: boolean; me: React.ReactNode; day: React.ReactNode; summary: React.ReactNode; days: React.ReactNode; marks: React.ReactNode;
  comingUp?: React.ReactNode; bus?: React.ReactNode; notices: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <header className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="ct-h1">Home</h1>
        <div className="flex flex-wrap items-center gap-2">
          {/* say where the admit card / hall ticket is, so nobody has to guess before exams */}
          {he ? <><Btn href="/dashboard/courses">My courses</Btn><Btn href="/dashboard/results">My results</Btn><Btn href="/dashboard/exam-timetable">Hall ticket</Btn></>
            : <><Btn href="/dashboard/progress">My progress</Btn><Btn href="/dashboard/report-cards">Report card</Btn><Btn href="/dashboard/exam-timetable">Admit card</Btn></>}
        </div>
      </header>

      {/* who I am (ID card) beside today's classes; then the summary, full width, with Twin */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <section className="ct-card ct-me-wash relative flex lg:col-span-4">{me}</section>
        <div className="flex min-w-0 lg:col-span-8">{day}</div>
      </div>
      {summary}

      {/* attendance and marks on the left; what is ahead, the bus and notices on the right (no half-empty boxes) */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-8">{days}{marks}</div>
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-4">{comingUp}{bus}{notices}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ID card
export function MeView({ name, he, photo, classSection, roll, admissionNo, phone, address, verify }: {
  name: string; he: boolean; photo?: string | null; classSection: string | null; roll: number | string | null; admissionNo: string | null;
  phone: string | null; address: string | null; verify: string | null;
}) {
  return (
    <div className="h-full w-full px-6 py-5">
      <div className="flex items-start gap-4">
        <Face name={name} photo={photo} size={72} />
        <div className="min-w-0 flex-1">
          <div className="pr-16 text-[18px] font-bold leading-6 text-[var(--ct-text)]">{name}</div>
          <div className="mt-1.5 flex flex-col gap-0.5 pr-14 text-[14px] [&_span]:whitespace-normal">
            {classSection && <Kv k={he ? "Batch" : "Class"} v={classSection} />}
            {roll != null && <Kv k="Roll" v={roll} />}
            {admissionNo && <Kv k={he ? "Enrolment no" : "Adm no"} v={admissionNo} />}
            {phone && <Kv k="Phone" v={phone} />}
          </div>
        </div>
      </div>
      {/* the address gets the card's full width under the photo row */}
      {address && <div className="mt-3 text-[14px] leading-5"><span className="text-[var(--ct-muted)]">Address: </span><span className="text-[var(--ct-text)]">{address}</span></div>}
      {verify && (
        <Link prefetch={false} href="/dashboard/id-card" className="ct-me-qr" aria-label="Open my ID card" title="Scan to check this ID card">
          <Qr data={verify} size={56} bare ink="#000000" />
        </Link>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- today
// The day on a time axis: hour marks, classes in one blue by state (done, now, later), breaks labelled, a crimson
// line at the current time. On phones a short list.
export function DayView({ periods: all, t, dayName }: { periods: Period[]; t: string; dayName: string }) {
  const periods = all.filter((p) => p.start && p.end);
  const now = periods.find((p) => p.start! <= t && t < p.end!) ?? null;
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
    <Card title={`Today, ${dayName}`} href="/dashboard/schedule" className="w-full">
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

// ---------------------------------------------------------------- coming up
export function ComingUpView({ items }: { items: ComingItem[] }) {
  if (!items.length) return null; // nothing ahead: no empty box
  return (
    <Card title="Coming up" href="/dashboard/calendar" className="w-full">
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
    </Card>
  );
}

// ---------------------------------------------------------------- marks: the figures above the chart
export function MarksTop({ he, standing }: { he: boolean; standing: Standing }) {
  const pct = (n: number | null) => (n == null ? null : `${Math.round(n * 10) / 10}%`);
  return (
    <div className="ct-metrics mb-5">
      <Metric label="Average" value={pct(standing.studentAvg)} kind="neutral" />
      <Metric label="Section rank" value={standing.sectionRank ? `${standing.sectionRank}/${standing.sectionSize}` : null} kind="neutral" />
      <Metric label={he ? "Year rank" : "Class rank"} value={standing.classRank ? `${standing.classRank}/${standing.classSize}` : null} kind="neutral" />
    </div>
  );
}

// ---------------------------------------------------------------- Twin insight for the student
// Worked out from their own record, shown as Twin, most useful first.
const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
export function studentInsights({ x, minimum, standing, homework }: {
  x: FamilyExtras; minimum: number; standing: Standing | null; homework: { title: string; subject: string; due: string }[];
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
  let run = 0; // present days in a row, newest last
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
  const rankOf = (k: string) => ["att-low", "trend", "hw", "weak", "att-ok", "streak", "rank", "strong"].indexOf(k);
  return out.sort((a, b) => rankOf(a.key) - rankOf(b.key));
}
