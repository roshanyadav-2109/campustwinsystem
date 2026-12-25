import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";
import { monthLabel, RUN_STATUS } from "@/lib/payroll";
import { Area, Ring, GREEN } from "@/components/charts";

type D = {
  headcount: number; joined_30: number; left_30: number; on_leave_today: number;
  pending_approvals?: number; probation_30?: number; docs_30?: number; docs_expired?: number; birthdays_7?: number;
  latest_run?: { month: string; status: string; employees: number } | null;
};

const SHADES = ["#3d7bfa", "#6d9bfb", "#9dbcfd", "#c6d8fe", "#e1ebff", "#aab2bf"];

// People at a glance for HR roles (and the owner, with fewer figures): graphs first, few words (owner, 25 Dec 2026).
// Counts only, no salary figures. Renders nothing for everyone else.
export async function HrDashboard({ checkedIn }: { checkedIn?: number }) {
  const ctx = await getCtx();
  if (!ctx.roles.some((r) => ["owner", "hr_head", "hr_exec"].includes(r))) return null;
  const today = todayIST();
  const from = (() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 13); return d.toISOString().slice(0, 10); })();
  const [dash, attQ, empQ, depQ] = await Promise.all([
    loose(ctx.db).rpc("home_dashboard", { p_org: ctx.org.id }),
    ctx.db.from("attendance").select("day").eq("org_id", ctx.org.id).gte("day", from).lte("day", today).in("status", ["present", "half_day"]).limit(20000),
    ctx.db.from("employee").select("department_id").eq("org_id", ctx.org.id).neq("status", "left").limit(20000),
    ctx.db.from("department").select("id, name").eq("org_id", ctx.org.id),
  ]);
  const d = dash.data as D | null;
  if (!d) return null;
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

  const Card = ({ title, right, className = "", children }: { title?: string; right?: React.ReactNode; className?: string; children: React.ReactNode }) => (
    <section className={`rounded-[14px] border border-[#e8eaee] bg-white p-5 ${className}`}>
      {(title || right) && <div className="mb-4 flex items-center gap-3"><h2 className="text-[15px] font-semibold">{title}</h2>{right && <div className="ml-auto text-[13px]">{right}</div>}</div>}
      {children}
    </section>
  );
  const Fig = ({ label, value, foot, href }: { label: string; value: React.ReactNode; foot?: React.ReactNode; href?: string }) => {
    const body = (
      <section className="h-full rounded-[14px] border border-[#e8eaee] bg-white p-5 transition-colors hover:border-[#cfd3da]">
        <p className="text-[13px] text-cx-muted">{label}</p>
        <p className="mt-2 text-[26px] font-semibold leading-8 tracking-[-0.02em] tabular-nums">{value}</p>
        {foot && <p className="mt-2 text-[12.5px] text-cx-muted">{foot}</p>}
      </section>
    );
    return href ? <Link href={href} className="block">{body}</Link> : body;
  };
  const link = "font-medium text-cx-link hover:underline";

  return (
    <section aria-label="People at a glance" className="mb-4 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Fig label="People" value={d.headcount} href={staffList ? "/employees" : undefined}
          foot={<><span className="font-medium text-[#0b8a3e]">+{d.joined_30}</span> joined, <span className="font-medium text-cx-bad">−{d.left_30}</span> left, 30 days</>} />
        <Fig label="On leave today" value={d.on_leave_today} href={staffList || ctx.employeeId ? "/leave/team" : undefined} />
        {hr ? <Fig label="Waiting for approval" value={d.pending_approvals ?? 0} href={staffList || ctx.canDecide ? "/approvals" : undefined} />
          : <Fig label="Checked in today" value={present} href="/register" />}
        {d.latest_run ? <Fig label="Payroll" value={monthLabel(d.latest_run.month)} foot={RUN_STATUS[d.latest_run.status] ?? d.latest_run.status} href={ctx.canSeePay || ctx.isOwner ? "/payroll" : undefined} />
          : <Fig label="Birthdays this week" value={d.birthdays_7 ?? 0} />}
      </div>

      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
        <Card title="In today" right={<Link href="/register" className={link}>Register</Link>}>
          <div className="flex items-center gap-5">
            <Ring pct={presentPct}><span><b className="block text-[22px] font-semibold tabular-nums">{presentPct}%</b><span className="text-[11.5px] text-cx-muted">{present}/{d.headcount}</span></span></Ring>
            <dl className="space-y-2.5 text-[13px]">
              <div><dt className="text-cx-muted">Checked in</dt><dd className="font-semibold tabular-nums">{present}</dd></div>
              <div><dt className="text-cx-muted">On leave</dt><dd className="font-semibold tabular-nums">{d.on_leave_today}</dd></div>
              <div><dt className="text-cx-muted">Not in yet</dt><dd className="font-semibold tabular-nums">{Math.max(0, d.headcount - present - d.on_leave_today)}</dd></div>
            </dl>
          </div>
        </Card>
        <Card title="Attendance, last 14 days" right={<Link href="/reports" className={link}>Reports</Link>}>
          {days.some((x) => x.v) ? <>
            <Area points={days} color={GREEN} label={`People checked in each day over the last 14 days, today ${present}`} />
            <div className="mt-2 flex justify-between text-[11.5px] text-cx-muted"><span>{days[0].label.slice(8)}/{days[0].label.slice(5, 7)}</span><span>Today</span></div>
          </> : <p className="py-10 text-center text-[14px] text-cx-muted">No attendance in the last 14 days</p>}
        </Card>
        <Card title="By department" right={staffList ? <Link href="/organisation" className={link}>Departments</Link> : undefined}>
          {top.length ? (
            <ul className="space-y-3">
              {top.map(([n, c], i) => (
                <li key={n}>
                  <div className="mb-1.5 flex justify-between gap-3 text-[13px]"><span className="truncate">{n}</span><span className="font-medium tabular-nums">{c}</span></div>
                  <div className="h-2 rounded-full bg-[#eef0f3]"><div className="h-2 rounded-full" style={{ width: `${(c / depMax) * 100}%`, background: SHADES[Math.min(i, SHADES.length - 1)] }} /></div>
                </li>
              ))}
            </ul>
          ) : <p className="text-[14px] text-cx-muted">No people yet</p>}
        </Card>
      </div>

      {hr && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Fig label="Probation ending, 30 days" value={d.probation_30 ?? 0} />
          <Fig label="Documents expiring, 30 days" value={d.docs_30 ?? 0} href="/documents/expiring" foot={d.docs_expired ? <span className="font-medium text-cx-bad">{d.docs_expired} expired</span> : undefined} />
          <Fig label="Birthdays this week" value={d.birthdays_7 ?? 0} />
          {checkedIn !== undefined && <Fig label="Checked in today" value={checkedIn} href="/register" />}
        </div>
      )}
    </section>
  );
}
