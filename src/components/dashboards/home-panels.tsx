import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { istShort } from "@/lib/ist";
import { cn } from "@/lib/utils";

// Home panels (0252): one database read each, streamed in on their own so the
// rest of the dashboard never waits for them.

type Period = { period: number; label: string; start: string | null; end: string | null; section?: string; subject: string | null; room?: string | null };
type MarksDue = { id: number; name: string; date: string; section: string; subject: string; missing: number; approval: string };
type LeaveBal = { name: string; paid: boolean; allowed: number; left: number; taken: number };
type MyDay = { periods: Period[]; substitutions: Period[]; to_check: number; marks: MarksDue[]; leave: LeaveBal[] };

const box = "rounded-md border border-hair bg-surface p-4";
const h = "text-[15px] font-semibold text-ink-900";
const sub = "text-[12px] font-semibold uppercase tracking-wide text-ink-500";

// The period running now, or the next one, from "HH:MM" times in India time.
function nowHM(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
function currentOrNext(periods: Period[]): { now: Period | null; next: Period | null } {
  const t = nowHM();
  const now = periods.find((p) => p.start && p.end && p.start <= t && t < p.end) ?? null;
  const next = periods.find((p) => p.start && p.start > t) ?? null;
  return { now, next };
}

function PeriodRow({ p, highlight }: { p: Period; highlight?: string }) {
  return (
    <li className={cn("flex items-baseline gap-3 rounded-sm px-2 py-1.5 text-[13px]", highlight && "bg-[#EBF3FC]")}>
      <span className="w-24 shrink-0 tabular text-ink-500">{p.start ? `${p.start}–${p.end ?? ""}` : p.label}</span>
      <span className="min-w-0 flex-1 truncate text-ink-900">
        {p.subject ?? "—"}{p.section ? <span className="text-ink-500"> · {p.section}</span> : null}{p.room ? <span className="text-ink-500"> · {p.room}</span> : null}
      </span>
      {highlight && <span className="shrink-0 text-[11px] font-semibold text-[#0F6CBD]">{highlight}</span>}
    </li>
  );
}

export async function MyDayPanel() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("teacher_my_day" as never);
  const d = data as MyDay | null;
  if (!d) return null;
  const { now, next } = currentOrNext(d.periods);
  return (
    <section className={cn(box, "mb-4")} aria-label="My day">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={h}>My day</h2>
        {next && <span className="text-[13px] text-ink-700">Next: <b className="font-semibold">{next.subject}</b>{next.section ? ` · ${next.section}` : ""} at {next.start}</span>}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0">
          <div className={sub}>Today&apos;s periods</div>
          {d.periods.length ? (
            <ul className="mt-1.5 space-y-0.5">
              {d.periods.map((p) => <PeriodRow key={p.period} p={p} highlight={p === now ? "Now" : p === next ? "Next" : undefined} />)}
            </ul>
          ) : <p className="mt-1.5 text-[13px] text-ink-500">No periods on your timetable today.</p>}
          {d.substitutions.length > 0 && (
            <>
              <div className={cn(sub, "mt-3")}>Substitution duty</div>
              <ul className="mt-1.5 space-y-0.5">{d.substitutions.map((p) => <PeriodRow key={`s${p.period}`} p={p} highlight="Cover" />)}</ul>
            </>
          )}
        </div>
        <div className="min-w-0">
          <div className={sub}>To do</div>
          <ul className="mt-1.5 space-y-1.5 text-[13px]">
            <li>
              <Link href="/dashboard/homework" className="flex items-baseline justify-between gap-2 hover:underline">
                <span>Homework to check</span><span className="tabular font-semibold">{d.to_check}</span>
              </Link>
            </li>
            {d.marks.map((m) => (
              <li key={m.id}>
                <Link href={`/dashboard/marks?assessment=${m.id}`} className="flex items-baseline justify-between gap-2 hover:underline">
                  <span className="min-w-0 truncate">{m.name} · {m.subject} · {m.section}</span>
                  <span className={cn("shrink-0 text-[12px] font-semibold", m.approval === "returned" ? "text-down" : "text-ink-700")}>
                    {m.approval === "returned" ? "Returned" : `${m.missing} to enter`}
                  </span>
                </Link>
              </li>
            ))}
            {!d.marks.length && <li className="text-ink-500">No marks waiting.</li>}
          </ul>
        </div>
        <div className="min-w-0">
          <div className={sub}>My leave</div>
          {d.leave.length ? (
            <ul className="mt-1.5 space-y-1 text-[13px]">
              {d.leave.map((l) => (
                <li key={l.name} className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate">{l.name}</span>
                  <span className="shrink-0 tabular">{l.paid ? <><b className="font-semibold">{l.left}</b> left</> : <>{l.taken} taken</>}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1.5 text-[13px] text-ink-500">No leave types set up.</p>}
          <Link href="/dashboard/hr" className="mt-2 inline-block text-[13px] font-medium text-[#0F6CBD] hover:underline">Apply for leave</Link>
        </div>
      </div>
    </section>
  );
}

type ClassSummary = { label: string; size: number; marked: boolean; absent: string[]; leave_pending: number; at_risk: number; fee_defaulters: number; birthdays: { name: string; on: string }[] };

// "2026-12-05" -> "05 Dec"
const DAY = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}`;
};

export async function ClassSummaryPanel({ sectionId }: { sectionId: number }) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("class_summary" as never, { p_section: sectionId } as never);
  const c = data as ClassSummary | null;
  if (!c) return null;
  const tile = (label: string, value: React.ReactNode, href?: string, tone?: "down" | "up") => {
    const inner = (
      <div className="rounded-sm border border-hair bg-surface p-3">
        <div className="text-[12px] font-semibold text-ink-700">{label}</div>
        <div className={cn("mt-1 text-[22px] font-semibold leading-none tabular", tone === "down" ? "text-down" : tone === "up" ? "text-up" : "text-ink-900")}>{value}</div>
      </div>
    );
    return href ? <Link href={href} className="block hover:opacity-90">{inner}</Link> : inner;
  };
  return (
    <section className={cn(box, "mb-4")} aria-label="Class summary">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className={h}>Class {c.label} today</h2>
        <span className="text-[13px] tabular text-ink-500">{c.size} students</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {tile("Attendance", c.marked ? "Marked" : "Not marked", `/dashboard/attendance?section=${sectionId}`, c.marked ? "up" : "down")}
        {tile("Absent today", c.marked ? c.absent.length : "—", `/dashboard/attendance?section=${sectionId}`)}
        {tile("Leave requests", c.leave_pending, "/dashboard/leave", c.leave_pending ? "down" : undefined)}
        {tile("Students at risk", c.at_risk, `/dashboard/progress?section=${sectionId}`, c.at_risk ? "down" : undefined)}
        {tile("Fees overdue", c.fee_defaulters)}
      </div>
      {(c.absent.length > 0 || c.birthdays.length > 0) && (
        <div className="mt-3 grid gap-3 text-[13px] sm:grid-cols-2">
          {c.absent.length > 0 && <p className="min-w-0"><span className="font-semibold">Absent: </span>{c.absent.join(", ")}</p>}
          {c.birthdays.length > 0 && (
            <p className="min-w-0"><span className="font-semibold">Birthdays this week: </span>{c.birthdays.map((b) => `${b.name} (${DAY(b.on)})`).join(", ")}</p>
          )}
        </div>
      )}
      <p className="mt-2 text-[12px] text-ink-500">Fees overdue is a count only, to follow up with parents.</p>
    </section>
  );
}

type StudentToday = { periods: Period[]; homework: { id: number; title: string; subject: string; due: string }[]; tests: { id: number; title: string; opens: string; closes: string | null }[] };

export async function StudentTodayPanel() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("student_today" as never);
  const d = data as StudentToday | null;
  if (!d) return null;
  const { now, next } = currentOrNext(d.periods);
  return (
    <section className={box} aria-label="Today">
      <h2 className={cn(h, "mb-3")}>Today</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="min-w-0">
          <div className={sub}>Timetable</div>
          {d.periods.length ? (
            <ul className="mt-1.5 space-y-0.5">{d.periods.map((p) => <PeriodRow key={p.period} p={p} highlight={p === now ? "Now" : p === next ? "Next" : undefined} />)}</ul>
          ) : <p className="mt-1.5 text-[13px] text-ink-500">No classes on the timetable today.</p>}
        </div>
        <div className="min-w-0">
          <div className={sub}>Homework due</div>
          {d.homework.length ? (
            <ul className="mt-1.5 space-y-1 text-[13px]">
              {d.homework.map((hw) => (
                <li key={hw.id}><Link href="/dashboard/homework" className="flex justify-between gap-2 hover:underline">
                  <span className="min-w-0 truncate">{hw.title} <span className="text-ink-500">· {hw.subject}</span></span>
                  <span className="shrink-0 tabular text-ink-700">{DAY(hw.due)}</span>
                </Link></li>
              ))}
            </ul>
          ) : <p className="mt-1.5 text-[13px] text-ink-500">Nothing due this week.</p>}
        </div>
        <div className="min-w-0">
          <div className={sub}>Upcoming tests</div>
          {d.tests.length ? (
            <ul className="mt-1.5 space-y-1 text-[13px]">
              {d.tests.map((t) => (
                <li key={t.id}><Link href="/dashboard/tests" className="flex justify-between gap-2 hover:underline">
                  <span className="min-w-0 truncate">{t.title}</span>
                  <span className="shrink-0 tabular text-ink-700">{istShort(t.opens)}</span>
                </Link></li>
              ))}
            </ul>
          ) : <p className="mt-1.5 text-[13px] text-ink-500">No tests this week.</p>}
        </div>
      </div>
    </section>
  );
}

export function PanelSkeleton({ height = 160 }: { height?: number }) {
  return <div className="mb-4 animate-pulse rounded-md border border-hair bg-surface" style={{ height }} />;
}
