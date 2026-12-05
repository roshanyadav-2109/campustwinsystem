// The student home's cards as plain views: data in, markup out (no database, no session). The live home
// (student-dashboard.tsx) feeds them real reads; the design page (/design/student) feeds them sample data, so the
// owner can design both school and college homes without the live backend (owner, 5 Dec).
import Link from "@/components/ui/hover-link";
import { Card, Face, Kv, Metric } from "@/ui/parts";
import { Icon } from "@/components/console/icons";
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
      <h1 className="sr-only">Home</h1>

      {/* who I am beside today's classes, full width; then a main column and a right column with Notices first
          (owner, 5 Dec: notices at priority) */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <section className="ct-card ct-me-wash relative flex lg:col-span-4">{me}</section>
        <div className="flex min-w-0 lg:col-span-8">{day}</div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-8">{summary}<QuickLinks he={he} />{comingUp}{days}{marks}</div>
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-4">{notices}{bus}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- quick links
// Under the summary (owner, 5 Dec: moved from the top): where the progress, report card and admit card / hall ticket live.
function QuickLinks({ he }: { he: boolean }) {
  const links: { href: string; label: string; icon: "pulse" | "exams" | "idcard" | "classes" }[] = he
    ? [{ href: "/dashboard/courses", label: "My courses", icon: "classes" }, { href: "/dashboard/results", label: "My results", icon: "pulse" }, { href: "/dashboard/exam-timetable", label: "Hall ticket", icon: "idcard" }]
    : [{ href: "/dashboard/progress", label: "My progress", icon: "pulse" }, { href: "/dashboard/report-cards", label: "Report card", icon: "exams" }, { href: "/dashboard/exam-timetable", label: "Admit card", icon: "idcard" }];
  return (
    <nav aria-label="Quick links" className="grid gap-3 sm:grid-cols-3">
      {links.map((l) => (
        <Link key={l.href} prefetch={false} href={l.href} className="ct-quick">
          <span className="ct-quick-ic" aria-hidden><Icon name={l.icon} size={18} /></span>
          <span className="flex-1 text-[14px] font-semibold text-[var(--ct-text)]">{l.label}</span>
          <span className="ct-quick-go" aria-hidden>›</span>
        </Link>
      ))}
    </nav>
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
          {/* the QR floats at the top right so the lines flow around it instead of breaking early */}
          {verify && (
            <Link prefetch={false} href="/dashboard/id-card" className="float-right mb-1 ml-3 block leading-[0]" aria-label="Open my ID card" title="Scan to check this ID card">
              <Qr data={verify} size={56} bare ink="#000000" />
            </Link>
          )}
          <div className="text-[18px] font-bold leading-6 text-[var(--ct-text)]">{name}</div>
          <div className="mt-1.5 flex flex-col gap-0.5 text-[14px]">
            {classSection && <Kv k={he ? "Batch" : "Class"} v={classSection} />}
            {roll != null && <Kv k="Roll" v={roll} />}
            {admissionNo && <Kv k={he ? "Enrolment no" : "Adm no"} v={admissionNo} />}
            {phone && <Kv k="Phone" v={phone} />}
          </div>
        </div>
      </div>
      {/* the address gets the card's full width under the photo row */}
      {address && <div className="mt-3 text-[14px] leading-5"><span className="text-[var(--ct-muted)]">Address: </span><span className="text-[var(--ct-text)]">{address}</span></div>}
    </div>
  );
}

// ---------------------------------------------------------------- today
// Semrush-style strip (owner, 5 Dec: Semrush designs don't look AI-made): equal cells split by thin lines; time,
// subject in bold, room. The class on now has a blue bar on top and the minutes left in blue; done classes go grey;
// the next one says Next. Flat: no shapes, gradients or shadows. Phones get a short list.
export function DayView({ periods: all, t, dayName }: { periods: Period[]; t: string; dayName: string }) {
  const periods = all.filter((p) => p.start && p.end);
  const now = periods.find((p) => p.start! <= t && t < p.end!) ?? null;
  if (!periods.length) {
    return <Card title={`Today, ${dayName}`} href="/dashboard/schedule" className="w-full"><div className="text-[14px] text-[var(--ct-muted)]">No classes today</div></Card>;
  }
  const tm = toMin(t);
  const next = periods.find((p) => p.start! > t) ?? null;
  return (
    <Card title={`Today, ${dayName}`} href="/dashboard/schedule" className="w-full">
      <ol className="ct-strip hidden sm:grid" style={{ gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))` }} aria-label="Today's classes">
        {periods.map((p) => {
          const state = p === now ? "now" : p.end! <= t ? "done" : "later";
          return (
            <li key={p.period} className={`ct-strip-cell is-${state}`} title={`${p.start}–${p.end} ${p.subject ?? "Free"}${p.room ? `, ${p.room}` : ""}`}>
              <span className="ct-strip-time">{p.start}–{p.end}</span>
              <span className="ct-strip-subj">{p.subject ?? "Free"}</span>
              <span className="ct-strip-note">{state === "now" ? `Now, ${toMin(p.end!) - tm} min left` : p === next ? "Next" : p.room ?? ""}</span>
            </li>
          );
        })}
      </ol>
      <ul className="flex flex-col gap-1 sm:hidden">
        {periods.map((p) => (
          <li key={p.period} className={`flex items-center gap-3 rounded-[8px] px-3 py-2 ${p === now ? "bg-[#eef3fd]" : ""}`}>
            <span className="w-12 shrink-0 text-[13px] tabular-nums text-[var(--ct-muted)]">{p.start}</span>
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
  // a row of what is next (owner, 5 Dec: placed in the main column): date capsule, title, what it is
  return (
    <Card title="Coming up" href="/dashboard/calendar" className="w-full">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.slice(0, 4).map((it) => (
          <li key={it.key}>
            <Link prefetch={false} href={it.href} className="ct-next">
              <span className="ct-capsule self-start">{new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${it.date.slice(0, 10)}T00:00:00Z`))}</span>
              <span className="line-clamp-2 text-[14px] font-semibold leading-5 text-[var(--ct-text)]">{it.title}</span>
              <span className="truncate text-[12px] text-[var(--ct-muted)]">{it.kind}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- marks: the figures above the chart
export function MarksTop({ he, standing, grade }: { he: boolean; standing: Standing; grade?: string | null }) {
  const pct = (n: number | null) => (n == null ? null : `${Math.round(n * 10) / 10}%`);
  return (
    <div className="ct-metrics mb-6">
      <Metric label="Average" value={pct(standing.studentAvg)} kind="neutral" />
      <Metric label="Section rank" value={standing.sectionRank ? `${standing.sectionRank}/${standing.sectionSize}` : null} kind="neutral"
        note={standing.sectionRank && standing.sectionSize ? <RankTrack rank={standing.sectionRank} size={standing.sectionSize} /> : undefined} />
      <Metric label={he ? "Year rank" : "Class rank"} value={standing.classRank ? `${standing.classRank}/${standing.classSize}` : null} kind="neutral"
        note={standing.classRank && standing.classSize ? <RankTrack rank={standing.classRank} size={standing.classSize} /> : undefined} />
      {grade && <Metric label="Grade" value={grade} kind="neutral" />}
    </div>
  );
}

// where I stand: a track from 1st (left) to last, a marker at my place (owner, 5 Dec: "my position ranking")
function RankTrack({ rank, size }: { rank: number; size: number }) {
  const at = size > 1 ? ((rank - 1) / (size - 1)) * 100 : 0;
  return (
    <span className="ct-rank" role="img" aria-label={`Position ${rank} of ${size}, 1st on the left`} title={`${rank} of ${size}`}>
      <i style={{ width: `${at}%` }} /><b style={{ left: `${at}%` }} />
    </span>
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
