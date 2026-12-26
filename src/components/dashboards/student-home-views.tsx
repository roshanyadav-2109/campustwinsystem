// The student home's cards as plain views: data in, markup out (no database, no session). The live home
// (student-dashboard.tsx) feeds them real reads; the design page (/design/student) feeds them sample data, so the
// owner can design both school and college homes without the live backend (owner, 5 Dec).
import Link from "@/components/ui/hover-link";
import { Card, Delta, EmptyArt, Face, Kv, NA } from "@/ui/parts";
import { FigBlock, FigBlocks } from "@/ui/fig-blocks";
import { Icon } from "@/ui/icon";
import { Qr } from "@/components/students/digital-id-card";
import type { TwinItem } from "@/components/attendance/twin-insight";
import type { FamilyExtras } from "@/components/dashboards/family-data";

export type Period = { period: number; label: string; start: string | null; end: string | null; subject: string | null; room?: string | null };
export type ComingItem = { key: string; date: string; title: string; kind: string; href: string; type?: "homework" | "test" | "event" };
export type Standing = { studentAvg: number | null; sectionRank: number | null; sectionSize: number | null; classRank: number | null; classSize: number | null };

const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };

// ---------------------------------------------------------------- the page layout
export function StudentHomeFrame({ he, me, day, summary, days, marks, comingUp, bus, notices, promo }: {
  he: boolean; me: React.ReactNode; day: React.ReactNode; summary: React.ReactNode; days: React.ReactNode; marks: React.ReactNode;
  comingUp?: React.ReactNode; bus?: React.ReactNode; notices: React.ReactNode; promo?: React.ReactNode;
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
        <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-[84px] lg:col-span-4">{/* sticks while scrolling (owner, 5 Dec: no blank area under the banner) */}{notices}{promo ?? <PromoFrame />}{bus && <div className="lg:hidden">{bus}</div>}{/* bus: phones only (owner, 5 Dec) */}</div>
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
  links.push({ href: "/dashboard/new-request", label: "New request", icon: "exams" });
  return (
    <nav aria-label="Quick links" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
export function MeView({ name, he, photo, gender, classSection, roll, admissionNo, phone, address, verify }: {
  name: string; he: boolean; photo?: string | null; gender?: string | null; classSection: string | null; roll: number | string | null; admissionNo: string | null;
  phone: string | null; address: string | null; verify: string | null;
}) {
  return (
    <div className="h-full w-full px-6 py-5">
      <div className="flex items-start gap-4">
        <Face name={name} photo={photo} gender={gender} official={false} size={72} />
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
// Coming up as a plain aligned table (owner, 5 Dec: icons, pills and the day strip looked generic AI): one line per
// item: date, title in bold, what it is in grey, and when it is due in plain text (crimson when it is tomorrow or today).
export function ComingUpView({ items, today }: { items: ComingItem[]; today?: string }) {
  if (!items.length) {
    return <Card title="Coming up" tab href="/dashboard/calendar" className="ct-tab-red w-full"><EmptyArt art="all-caught-up" title="You're all caught up" note="No homework, tests or events in the next few days." /></Card>;
  }
  const t0 = today ?? new Date().toISOString().slice(0, 10);
  const base = Date.parse(`${t0}T00:00:00Z`);
  const when = (iso: string) => { const n = Math.round((Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - base) / 86400000); return n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`; };
  const day = (iso: string) => { const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`); return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`; }; // no commas
  return (
    <Card title="Coming up" tab href="/dashboard/calendar" className="ct-tab-red w-full">
      <table className="ct-due">
        <tbody>
          {items.slice(0, 5).map((it) => {
            const w = when(it.date);
            return (
              <tr key={it.key}>
                <td className="ct-due-date">{day(it.date)}</td>
                <td className="ct-due-title"><Link prefetch={false} href={it.href}>{it.title}</Link></td>
                <td className="ct-due-kind">{it.kind}</td>
                <td className={`ct-due-when${w === "Today" || w === "Tomorrow" ? " is-soon" : ""}`}>{w}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

// ---------------------------------------------------------------- what's new
// A banner about the latest CampusTwin update (owner, 5 Dec: in place of Next exam and Library; small corners)
// A promo frame (owner, 6 Dec: the recap is parked): an image slot the owner will fill, a title and a button.
// `image` and `href` come later; until then the slot is a plain panel and the button goes nowhere.
export function PromoFrame({ image, title = "New updates", cta = "See what's new", href }: { image?: string; title?: string; cta?: string; href?: string }) {
  return (
    <section className="ct-promoframe" aria-label={title}>
      {/* eslint-disable-next-line @next/next/no-img-element -- owner-supplied promo picture */}
      {image ? <img src={image} alt="" className="ct-promoframe-img" /> : <div className="ct-promoframe-img" aria-hidden />}
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <h2 className="text-[16px] font-semibold text-[var(--ct-text)]">{title}</h2>
        {href ? <Link prefetch={false} href={href} className="ct-promoframe-cta">{cta}</Link>
          : <button type="button" className="ct-promoframe-cta">{cta}</button>}
      </div>
    </section>
  );
}

// A personal monthly recap (owner, 5 Dec: users are students of institutions that bought CampusTwin, so speak to
// them like CRED / District do, never a sales pitch): the month, the big figure, a few wins, a link to their progress.
export type Recap = { month: string; attendance: number | null; rank?: { at: number; of: number; group: string } | null; avg?: number | null; up?: boolean | null; prevMonth?: string; days?: ("present" | "absent" | "late" | "leave" | "holiday")[]; href: string };
// Wrapped-style card (owner, 5 Dec: the gradient, orb and pills looked AI): one flat crimson, big type, plain stat lines,
// and the month's attendance drawn as a row of squares (white = present, faint = absent or off).
export function RecapBanner({ r }: { r: Recap }) {
  return (
    <section className="ct-recap" aria-label={`Your ${r.month}`}>
      <div className="ct-recap-month">Your {r.month}</div>
      {r.attendance != null && <div className="ct-recap-big">{Math.round(r.attendance)}%</div>}
      <div className="ct-recap-sub">attendance</div>
      {r.days && r.days.length > 0 && (
        <div className="ct-recap-days" role="img" aria-label={`${r.days.filter((d) => d === "present" || d === "late").length} days present`}>
          {r.days.map((d, k) => <i key={k} className={d === "present" || d === "late" ? "on" : d === "absent" ? "off" : "rest"} />)}
        </div>
      )}
      <ul className="ct-recap-stats">
        {r.rank && <li><b>{ordinalOf(r.rank.at)}</b> in {r.rank.group}</li>}
        {r.avg != null && <li><b>{r.avg}%</b> results average</li>}
        {r.up != null && <li><b>{r.up ? "Up" : "Down"}</b> from {r.prevMonth ?? "last month"}</li>}
      </ul>
      <Link prefetch={false} href={r.href} className="ct-recap-cta">See your recap</Link>
    </section>
  );
}
const ordinalOf = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// ---------------------------------------------------------------- next exam
// A countdown to the next exam and its first papers (owner, 5 Dec: use the space under the notices)
export type ExamPaper = { date: string; subject: string; time?: string };
const capsDay = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export function NextExamView({ name, today, papers, he }: { name: string; today: string; papers: ExamPaper[]; he: boolean }) {
  if (!papers.length) return null;
  const days = Math.max(0, Math.round((Date.parse(papers[0].date) - Date.parse(today)) / 86400000));
  return (
    <Card title="Next exam" href="/dashboard/exam-timetable" className="w-full">
      <div className="flex items-baseline gap-2">
        <span className="ct-fig" style={{ fontSize: 34 }}>{days}</span>
        <span className="text-[14px] text-[var(--ct-text)]">{days === 1 ? "day" : "days"} to <b className="font-semibold">{name}</b></span>
      </div>
      <ul className="mt-4 flex flex-col gap-2.5">
        {papers.slice(0, 3).map((p) => (
          <li key={p.date + p.subject} className="flex items-center gap-3">
            <span className="ct-capsule w-[64px] justify-center">{capsDay(p.date)}</span>
            <span className="min-w-0 flex-1 truncate text-[14px] text-[var(--ct-text)]">{p.subject}</span>
            {p.time && <span className="text-[12px] tabular-nums text-[var(--ct-muted)]">{p.time}</span>}
          </li>
        ))}
      </ul>
      <Link prefetch={false} href="/dashboard/exam-timetable" className="ct-detail-link">{he ? "Hall ticket" : "Admit card"}<span aria-hidden> ›</span></Link>
    </Card>
  );
}

// ---------------------------------------------------------------- library
export type LibraryBook = { title: string; due: string };
export function LibraryView({ books, today }: { books: LibraryBook[]; today: string }) {
  if (!books.length) return null;
  return (
    <Card title="Library" href="/dashboard/library" className="w-full">
      <ul className="flex flex-col gap-3">
        {books.map((b) => {
          const late = b.due < today;
          return (
            <li key={b.title} className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-[14px] text-[var(--ct-text)]" title={b.title}>{b.title}</span>
              <span className={`ct-capsule ${late ? "is-late" : ""}`}>{late ? "Overdue" : `Due ${capsDay(b.due)}`}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- marks: the figures above the chart
export function MarksTop({ he, standing, grade, prevAvg }: { he: boolean; standing: Standing; grade?: string | null; prevAvg?: number | null }) {
  const pct = (n: number | null) => (n == null ? null : `${Math.round(n * 10) / 10}%`);
  return (
    <FigBlocks>
      {/* green up / red down: the percent change of the average since the last exam (owner, 6 Dec) */}
      <FigBlock label="Average" value={pct(standing.studentAvg) ?? <NA size={28} />}>
        {standing.studentAvg != null && prevAvg ? <Delta pct={Math.round(((standing.studentAvg - prevAvg) / prevAvg) * 1000) / 10} /> : null}
      </FigBlock>
      <FigBlock label="Section rank" value={standing.sectionRank || <NA size={28} />}>
        {standing.sectionRank && standing.sectionSize ? <><small>/{standing.sectionSize}</small><span className="w-full"><RankTrack rank={standing.sectionRank} size={standing.sectionSize} /></span></> : null}
      </FigBlock>
      <FigBlock label={he ? "Year rank" : "Class rank"} value={standing.classRank || <NA size={28} />}>
        {standing.classRank && standing.classSize ? <><small>/{standing.classSize}</small><span className="w-full"><RankTrack rank={standing.classRank} size={standing.classSize} /></span></> : null}
      </FigBlock>
      {grade && <FigBlock label="Grade" value={grade} />}
    </FigBlocks>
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
// Only what the page does not already show (owner, 5 Dec: "it just turns the summary into sentences"): each insight
// combines facts: the attendance buffer, a weekday pattern in absences, deadlines that clash, the subject that most
// pulls the average down, and the change since the previous exam (which is not on the page).
const WEEKDAY = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const dShort = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export function studentInsights({ x, minimum, homework, tests = [] }: {
  x: FamilyExtras; minimum: number; standing?: Standing | null; homework: { title: string; subject: string; due: string }[];
  tests?: { title: string; date: string }[];
}): TwinItem[] {
  const out: TwinItem[] = [];
  // 1. attendance buffer, or what it takes to recover
  const P = x.attPresent, T = x.attTotal;
  if (T >= 5) {
    const pct = (P / T) * 100;
    if (pct < minimum) {
      const need = Math.max(1, Math.ceil((minimum * T - 100 * P) / (100 - minimum)));
      out.push({ key: "att-low", label: "Attendance", text: `You need **${need} school ${need === 1 ? "day" : "days"} in a row** without an absence to get back above the ${minimum}% minimum.` });
    } else {
      const spare = Math.floor((100 * P) / minimum - T);
      out.push({ key: "att-ok", label: "Attendance", text: spare > 0 ? `You can still miss **${spare} ${spare === 1 ? "day" : "days"}** and stay above the ${minimum}% minimum.` : `**One more absence** takes you below the ${minimum}% minimum.` });
    }
  }
  // 2. a weekday pattern in the absences
  const abs = x.days.filter((d) => d.status === "absent");
  if (abs.length >= 2) {
    const by = new Map<number, number>();
    for (const d of abs) { const w = new Date(`${d.date.slice(0, 10)}T00:00:00Z`).getUTCDay(); by.set(w, (by.get(w) ?? 0) + 1); }
    const [w, n] = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
    if (n >= 2) out.push({ key: "weekday", label: "Pattern", text: `${n === abs.length ? `All ${n}` : `${n} of ${abs.length}`} of your recent absences were on **${WEEKDAY[w]}**.` });
  }
  // 3. deadlines that clash (two within a day of each other)
  const due = [...homework.map((h) => ({ what: `${h.subject} ${h.title.toLowerCase().startsWith("chapter") ? "homework" : `"${h.title}"`}`, date: h.due })), ...tests.map((t) => ({ what: t.title, date: t.date }))]
    .sort((a, b) => a.date.localeCompare(b.date));
  for (let k = 1; k < due.length; k++) {
    const gap = (Date.parse(due[k].date) - Date.parse(due[k - 1].date)) / 86400000;
    if (gap <= 1) { out.push({ key: "clash", label: "Deadlines", text: `**${due[k - 1].what}** and **${due[k].what}** fall together around ${dShort(due[k - 1].date)}, so start the first one now.` }); break; }
  }
  // 4. the subject that pulls the average down most
  const ms = [...x.marks].sort((a, b) => a.pct - b.pct);
  if (ms.length >= 3 && x.avg != null && x.avg - ms[0].pct >= 5) {
    out.push({ key: "weak", label: "Results", text: `**${ms[0].subject}** is ${x.avg - ms[0].pct} points under your average, so a few more marks there lift your result the most.` });
  }
  // 5. the change since the previous exam (not shown elsewhere)
  if (x.avg != null && x.prevAvg != null && x.prevExam && x.avg !== x.prevAvg) {
    const d = x.avg - x.prevAvg;
    out.push({ key: "trend", label: "Since last exam", text: d > 0 ? `You are **up ${d} points** since ${x.prevExam}.` : `You are **down ${-d} points** since ${x.prevExam}.` });
  }
  const rankOf = (k: string) => ["att-low", "clash", "weekday", "weak", "trend", "att-ok"].indexOf(k);
  return out.sort((a, b) => rankOf(a.key) - rankOf(b.key));
}
