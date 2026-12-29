import { getCtx } from "@/lib/context";
import { todayIST } from "@/lib/format";
import { monthLabel, RUN_STATUS } from "@/lib/payroll";
import { Area, Ring, GREEN } from "@/components/charts";
import { Kpi, Section, Chip, Empty } from "@/components/ui";
import { Pic } from "@/components/pic";
import { Key } from "@/components/split";
import type { PicName } from "@/lib/pictures";

export type HrFigures = {
  headcount: number; joined_30: number; left_30: number; on_leave_today: number;
  pending_approvals?: number; probation_30?: number; docs_30?: number; docs_expired?: number; birthdays_7?: number;
  latest_run?: { month: string; status: string; employees: number } | null;
};
const LEAVE = "#f7b844", OUT = "#ef4a5f";

// People at a glance for HR roles (and the owner, with fewer figures): pictures and graphs first, few words (owner, 25 and 29 Dec 2026).
// Counts only, no salary figures.
export async function HrDashboard({ d, checkedIn }: { d: HrFigures; /** counted by the database: the list below is cut at a limit in a big institution */ checkedIn?: number }) {
  const ctx = await getCtx();
  const today = todayIST();
  const from = (() => { const x = new Date(`${today}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - 13); return x.toISOString().slice(0, 10); })();
  const [attQ, empQ, depQ] = await Promise.all([
    ctx.db.from("attendance").select("day").eq("org_id", ctx.org.id).gte("day", from).lte("day", today).in("status", ["present", "half_day"]).limit(20000),
    ctx.db.from("employee").select("department_id").eq("org_id", ctx.org.id).neq("status", "left").limit(20000),
    ctx.db.from("department").select("id, name").eq("org_id", ctx.org.id),
  ]);
  const hr = d.pending_approvals !== undefined;
  const staffList = ctx.isAdmin || ctx.isManager;

  const perDay = new Map<string, number>();
  for (const r of (attQ.data ?? []) as { day: string }[]) perDay.set(r.day, (perDay.get(r.day) ?? 0) + 1);
  const days = Array.from({ length: 14 }, (_, i) => { const x = new Date(`${from}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + i); const k = x.toISOString().slice(0, 10); return { label: k, v: perDay.get(k) ?? 0 }; });
  const present = checkedIn ?? perDay.get(today) ?? 0;
  const presentPct = d.headcount ? Math.round((present / d.headcount) * 100) : 0;

  const names = new Map(((depQ.data ?? []) as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const byDep = new Map<string, number>();
  for (const e of (empQ.data ?? []) as { department_id: number | null }[]) {
    const n = (e.department_id != null && names.get(e.department_id)) || "No department";
    byDep.set(n, (byDep.get(n) ?? 0) + 1);
  }
  const deps = [...byDep.entries()].sort((a, b) => b[1] - a[1]);
  const top = deps.slice(0, 5);
  if (deps.length > 5) top.push(["Others", deps.slice(5).reduce((s, x) => s + x[1], 0)]);
  const depMax = Math.max(1, ...top.map((x) => x[1]));
  const away = d.on_leave_today, notIn = Math.max(0, d.headcount - present - away);
  const soon: { label: string; n: number; pic: PicName; href?: string; bad?: number }[] = hr ? [
    { label: "Birthdays", n: d.birthdays_7 ?? 0, pic: "cake" },
    { label: "Probation ending", n: d.probation_30 ?? 0, pic: "clock", href: ctx.isAdmin ? "/probation" : undefined },
    { label: "Papers expiring", n: d.docs_30 ?? 0, pic: "bell", href: "/documents/expiring", bad: d.docs_expired },
  ] : [];

  return (
    <section aria-label="People at a glance" className="mb-3 space-y-3">
      <div className="grid grid-cols-2 gap-3 max-sm:gap-2 xl:grid-cols-4">
        <Kpi label="Staff" value={d.headcount} pic="people" href={staffList ? "/employees" : undefined}>
          <span className="flex flex-wrap gap-x-3 text-[13px]"><span className="text-[#0b8a3e]">{d.joined_30} joined</span><span className={d.left_30 ? "text-cx-bad" : "text-cx-text-2"}>{d.left_30} left</span></span>
        </Kpi>
        <Kpi label="On leave" value={away} pic="leave" href={staffList || ctx.employeeId ? "/leave/team" : undefined}><span className="text-[13px] text-cx-text-2">today</span></Kpi>
        {hr ? <Kpi label="To approve" value={d.pending_approvals ?? 0} pic="approve" href={staffList || ctx.canDecide ? "/approvals" : undefined}><span className={`text-[13px] ${d.pending_approvals ? "text-cx-bad" : "text-[#0b8a3e]"}`}>{d.pending_approvals ? "Waiting for you" : "All done"}</span></Kpi>
          : <Kpi label="Birthdays this week" value={d.birthdays_7 ?? 0} pic="cake" />}
        {d.latest_run ? <Kpi label="Salary" value={<span className="text-[19px] max-sm:block max-sm:text-[16px] max-sm:leading-6">{monthLabel(d.latest_run.month)}</span>} pic="money" href={ctx.canSeePay || ctx.isOwner ? "/payroll" : undefined}>
          <Chip tone={d.latest_run.status === "paid" ? "ok" : d.latest_run.status === "reversed" ? "bad" : "warn"}>{RUN_STATUS[d.latest_run.status] ?? d.latest_run.status}</Chip></Kpi>
          : <Kpi label="Salary" value="N/A" pic="money" href={ctx.canSeePay || ctx.isOwner ? "/payroll" : undefined} />}
      </div>

      <div className="grid items-stretch gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)]">
        <Section title="In today">
          <a href="/register" className="flex flex-col items-center gap-5">
            <Ring pct={presentPct} size={150}><span><b className="block text-[28px] font-bold leading-8 tracking-[-0.02em] tabular-nums">{present}</b><span className="text-[13px] text-cx-text-2">of {d.headcount}</span></span></Ring>
            <span className="flex w-full flex-wrap justify-center gap-x-4 gap-y-1.5 text-[13px]"><Key ink={GREEN}>In <b className="font-semibold">{present}</b></Key><Key ink={LEAVE}>On leave <b className="font-semibold">{away}</b></Key><Key ink={OUT}>Not in <b className="font-semibold">{notIn}</b></Key></span>
          </a>
        </Section>
        <Section title="Attendance, last 14 days">
          {days.some((x) => x.v) ? <a href="/register/month" className="block">
            <Area points={days} color={GREEN} height={190} label={`People checked in each day over the last 14 days, today ${present}`} />
            <span className="mt-2 flex justify-between text-[12.5px] text-cx-text-2"><span>{days[0].label.slice(8)}/{days[0].label.slice(5, 7)}</span><span>Today</span></span>
          </a> : <Empty pic="clock">Nobody has checked in yet</Empty>}
        </Section>
        <Section title="Departments">
          {top.length ? (
            <ul className="sec-fill gap-3.5">
              {top.map(([n, c]) => (
                <li key={n}>
                  <span className="mb-1.5 flex justify-between gap-3 text-[13.5px]"><span className="truncate">{n}</span><b className="font-semibold tabular-nums">{c}</b></span>
                  <span className="block h-2 rounded-full bg-[#eeeff2]"><span className="block h-2 rounded-full bg-cx-main" style={{ width: `${(c / depMax) * 100}%` }} /></span>
                </li>
              ))}
            </ul>
          ) : <Empty pic="people">No staff yet</Empty>}
        </Section>
      </div>

      {soon.length > 0 && (
        <div className="grid grid-cols-3 gap-3 max-sm:gap-2">
          {soon.map((x) => {
            const inside = <><Pic name={x.pic} size={60} /><span className="min-w-0"><b className="block text-[23px] font-bold leading-7 tabular-nums">{x.n}</b><span className="block text-[14px] leading-5 max-sm:text-[13px]">{x.label}</span>{!!x.bad && <span className="block text-[13px] text-cx-bad">{x.bad} expired</span>}</span></>;
            const cls = "edge flex min-w-0 items-center gap-4 rounded-xl bg-white px-5 py-4 max-sm:flex-col max-sm:gap-2 max-sm:px-2 max-sm:text-center";
            return x.href ? <a key={x.label} href={x.href} className={`${cls} transition-colors hover:border-cx-main`}>{inside}</a> : <div key={x.label} className={cls}>{inside}</div>;
          })}
        </div>
      )}
    </section>
  );
}
