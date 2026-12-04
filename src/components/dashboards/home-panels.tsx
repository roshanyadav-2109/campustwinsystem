import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { istShort } from "@/lib/ist";
import { cn } from "@/lib/utils";

// Home panels (0252): one database read each, streamed in on their own so the
// rest of the dashboard never waits for them. The teacher home draws its own cards
// (teacher-dashboard.tsx) from teacher_my_day and class_summary; the types live here.

export type Period = { period: number; label: string; start: string | null; end: string | null; section?: string; subject: string | null; room?: string | null };
type MarksDue = { id: number; name: string; date: string; section: string; subject: string; missing: number; approval: string };
type LeaveBal = { name: string; paid: boolean; allowed: number; left: number; taken: number };
export type MyDay = { periods: Period[]; substitutions: Period[]; to_check: number; marks: MarksDue[]; leave: LeaveBal[] };

const box = "rounded-md border border-hair bg-surface p-4";
const h = "text-[15px] font-semibold text-ink-900";
const sub = "text-[12px] font-semibold uppercase tracking-wide text-ink-500";

// The period running now, or the next one, from "HH:MM" times in India time.
function nowHM(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
export function currentOrNext(periods: Period[]): { now: Period | null; next: Period | null } {
  const t = nowHM();
  const now = periods.find((p) => p.start && p.end && p.start <= t && t < p.end) ?? null;
  const next = periods.find((p) => p.start && p.start > t) ?? null;
  return { now, next };
}

function PeriodRow({ p, highlight }: { p: Period; highlight?: string }) {
  return (
    <li className={cn("flex items-baseline gap-3 rounded-sm px-2 py-1.5 text-[13px]", highlight && "bg-[#f4f5f5]")}>
      <span className="w-24 shrink-0 tabular text-ink-500">{p.start ? `${p.start}–${p.end ?? ""}` : p.label}</span>
      <span className="min-w-0 flex-1 truncate text-ink-900">
        {p.subject ?? "—"}{p.section ? <span className="text-ink-500"> {p.section}</span> : null}{p.room ? <span className="text-ink-500"> {p.room}</span> : null}
      </span>
      {highlight && <span className="shrink-0 text-[11px] font-semibold text-[#2a5ee0]">{highlight}</span>}
    </li>
  );
}

// "2026-12-05" -> "05 Dec"
const DAY = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]}`;
};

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
          ) : <p className="mt-1.5 text-[13px] text-ink-500">No classes today.</p>}
        </div>
        <div className="min-w-0">
          <div className={sub}>Homework due</div>
          {d.homework.length ? (
            <ul className="mt-1.5 space-y-1 text-[13px]">
              {d.homework.map((hw) => (
                <li key={hw.id}><Link href="/dashboard/homework" className="flex justify-between gap-2 hover:underline">
                  <span className="min-w-0 truncate">{hw.title} <span className="text-ink-500">{hw.subject}</span></span>
                  <span className="shrink-0 tabular text-ink-700">{DAY(hw.due)}</span>
                </Link></li>
              ))}
            </ul>
          ) : <p className="mt-1.5 text-[13px] text-ink-500">Nothing due.</p>}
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
          ) : <p className="mt-1.5 text-[13px] text-ink-500">No tests.</p>}
        </div>
      </div>
    </section>
  );
}

export function PanelSkeleton({ height = 160 }: { height?: number }) {
  return <div className="mb-4 animate-pulse rounded-md border border-hair bg-surface" style={{ height }} />;
}
