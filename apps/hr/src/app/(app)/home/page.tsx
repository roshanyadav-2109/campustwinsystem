import Link from "next/link";
import { getCtx } from "@/lib/context";
import { todayIST, fmtShort, fmtTime } from "@/lib/format";
import { loose } from "@/lib/loose";
import { leaveStartMonth, leaveYearOf } from "@/lib/time";
import { monthLabel } from "@/lib/payroll";
import { PageHeader, Section, Kpi, Chip, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { HrDashboard, type HrFigures } from "@/components/hr-dashboard";
import { LeaveCards } from "@/components/leave-cards";
import { Jobs, Pic, type Job } from "@/components/pic";
import { picOf } from "@/lib/pictures";
import { menuFor } from "@/lib/nav";
import { checkIn, checkOut } from "../actions";

export const metadata = { title: "Home" };

export default async function Home() {
  const ctx = await getCtx();
  const { db, org, employeeId, isAdmin, isManager, roles } = ctx;
  const today = todayIST();
  // HR roles get headcount, leave today and one approvals total from the HR dashboard above; the
  // strip below then adds only what it lacks. Other approvers count what waits for them, by the
  // same rule as the Approvals inbox.
  const hrRole = roles.some((r) => ["owner", "hr_head", "hr_exec"].includes(r));
  const approverOnly = (isAdmin || isManager) && !hrRole;

  const [me, att, balances, pending, staff, presentToday, onLeave, slip, dash] = await Promise.all([
    employeeId ? db.from("employee").select("full_name").eq("id", employeeId).single() : Promise.resolve({ data: null }),
    // The shift day (a night shift stays on yesterday until it is over), not the calendar day.
    employeeId ? loose(db).rpc("my_today", { p_org: org.id }).then((r) => ({ data: (r.data?.[0] ?? null) as { check_in: string | null; check_out: string | null; status: string | null } | null })) : Promise.resolve({ data: null }),
    // Each type's balance in the leave year it is in now (the organisation's leave year, not the calendar year).
    employeeId ? db.rpc("leave_balances", { p_org: org.id, p_employee: employeeId }) : Promise.resolve({ data: [] }),
    approverOnly ? db.rpc("approval_inbox", { p_org: org.id }, { count: "exact", head: true }) : Promise.resolve({ count: 0 }),
    approverOnly ? db.from("employee").select("id", { count: "exact", head: true }).eq("org_id", org.id).neq("status", "left") : Promise.resolve({ count: 0 }),
    isAdmin || isManager ? db.from("attendance").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("day", today).in("status", ["present", "half_day"]) : Promise.resolve({ count: 0 }),
    approverOnly ? db.from("leave_request").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "approved").lte("from_date", today).gte("to_date", today) : Promise.resolve({ count: 0 }),
    // Newest payslip's month only (no amounts, so no salary on Home).
    employeeId ? loose(db).rpc("my_latest_payslip", { p_org: org.id }).then((r) => ({ data: (r.data?.[0] ?? null) as { payslip_id: number; month: string } | null })) : Promise.resolve({ data: null }),
    hrRole ? loose(db).rpc("home_dashboard", { p_org: org.id }).then((r) => (r.data ?? null) as HrFigures | null) : Promise.resolve(null),
  ]);

  // First name, skipping titles such as Dr. or Mrs.
  const name = me.data?.full_name?.split(/\s+/).find((w) => !/^(dr|mr|mrs|ms|miss|prof|shri|smt|sri)\.?$/i.test(w));
  const a = att.data;
  const paidTypes = (balances.data ?? []).filter((b) => b.is_paid);
  const waiting = dash?.pending_approvals ?? pending.count ?? 0;
  // What this person can do, most used first; only pages their own menu holds.
  const menu = menuFor(ctx), mine = new Set([...menu.areas, ...menu.groups.flatMap((g) => g.areas)].flatMap((x) => x.pages.map((p) => p.href)));
  const editor = roles.some((r) => r === "hr_head" || r === "hr_exec");
  const all: (Job & { when?: boolean })[] = hrRole || isAdmin || ctx.canSeePay ? [
    { href: "/approvals", label: "Approve", count: waiting }, { href: "/employees/new", label: "Add staff", when: editor }, { href: "/register", label: "Attendance" }, { href: "/leave/team", label: "Leave" },
    { href: "/payroll", label: "Pay salary" }, { href: "/letters", label: "Write a letter" }, { href: "/recruitment/pipeline", label: "Hire" }, { href: "/claims", label: "Money back" }, { href: "/reports", label: "Reports" },
  ] : [
    { href: "/approvals", label: "Approve", count: waiting }, { href: "/leave", label: "Apply for leave" }, { href: "/payslips", label: "Payslips" }, { href: "/attendance", label: "My attendance" },
    { href: "/claims", label: "Get money back" }, { href: "/my-requests", label: "Ask HR" }, { href: "/chat", label: "Chat" }, { href: "/profile", label: "My profile" }, { href: "/policies", label: "Policies" }, { href: "/training", label: "Training" },
  ];
  const jobs = all.filter((x) => x.when ?? mine.has(x.href)).slice(0, 9);

  const inNow = !!a?.check_in && !a.check_out;
  const today_ = employeeId && (
    <section aria-label="Today" className="edge mb-3 flex flex-wrap items-center gap-4 rounded-xl bg-white px-5 py-4 max-sm:gap-3">
      <Pic name="clock" size={72} />
      <div className="min-w-0 flex-1">
        <p className="text-[18px] font-semibold tracking-[-0.01em]">{!a?.check_in ? "Not checked in" : inNow ? "You are in" : "Done for today"}</p>
        {a?.check_in && <p className="text-[13.5px] text-cx-text-2">In at <b className="font-semibold text-cx-text">{fmtTime(a.check_in)}</b>{a.check_out && <>, out at <b className="font-semibold text-cx-text">{fmtTime(a.check_out)}</b></>}</p>}
      </div>
      {!a?.check_in && <ActionForm action={checkIn} className="max-sm:w-full"><Submit className={`${btnPrimary} !h-12 !px-8 !text-[15px] max-sm:w-full`} pending="Checking in">Check in</Submit></ActionForm>}
      {inNow && <ActionForm action={checkOut} className="max-sm:w-full"><Submit className={`${btnGhost} !h-12 !px-8 !text-[15px] max-sm:w-full`} pending="Checking out">Check out</Submit></ActionForm>}
    </section>
  );

  return (
    <div>
      <PageHeader title={name ? `Hello, ${name}` : "Home"} sub={fmtShort(today)} />
      {today_}
      <Jobs items={jobs} />
      {dash && <HrDashboard d={dash} checkedIn={isAdmin || isManager ? presentToday.count ?? 0 : undefined} />}

      {approverOnly && (
        <div className="mb-3 grid grid-cols-2 gap-3 max-sm:gap-2 xl:grid-cols-4">
          <Kpi label="Staff" value={staff.count ?? 0} pic="people" href="/employees" />
          <Kpi label="In today" value={presentToday.count ?? 0} pic="clock" href="/register" />
          <Kpi label="On leave today" value={onLeave.count ?? 0} pic="leave" href="/leave/team" />
          <Kpi label="To approve" value={pending.count ?? 0} pic="approve" href="/approvals" />
        </div>
      )}

      <div className="space-y-3">
        {!employeeId && (
          <Section title="Your access">
            <p className="text-[14px] text-cx-text-2">To see your own attendance and leave, add yourself to the staff list with this sign-in email.</p>
          </Section>
        )}
        {employeeId && paidTypes.length > 0 && (
          <section>
            <h2 className="mb-2.5 mt-5 text-[16px] font-semibold tracking-[-0.01em]">My leave</h2>
            <LeaveCards items={paidTypes} />
          </section>
        )}
        {employeeId && slip.data && (
          <section className="edge flex items-center gap-4 rounded-xl bg-white px-5 py-3.5">
            <Pic name="receipt" size={58} />
            <p className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">Payslip</span><span className="block text-[13.5px] text-cx-text-2">{monthLabel(slip.data.month)}</span></p>
            <Link href={`/print/payslip/${slip.data.payslip_id}`} className={btnGhost}>Open</Link>
          </section>
        )}

        {isAdmin && <SetupChecklist />}
      </div>
    </div>
  );
}

async function SetupChecklist() {
  const { db, org } = await getCtx();
  const settings = await db.from("settings").select("leave_year, fy_start_month").eq("org_id", org.id).maybeSingle();
  // The leave year now, by the organisation's setting (a financial year is named by the year it started in).
  const year = leaveYearOf(todayIST(), leaveStartMonth(settings.data));
  const [d, t, e, al] = await Promise.all([
    db.from("department").select("id", { count: "exact", head: true }).eq("org_id", org.id),
    db.from("leave_type").select("id", { count: "exact", head: true }).eq("org_id", org.id),
    db.from("employee").select("id", { count: "exact", head: true }).eq("org_id", org.id),
    db.from("leave_ledger").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("kind", "allocation").eq("year", year),
  ]);
  const steps = [
    { done: (d.count ?? 0) > 0, label: "Add departments and job titles", href: "/organisation" },
    { done: (t.count ?? 0) > 0, label: "Set up leave types", href: "/leave/policy" },
    { done: (e.count ?? 0) > 0, label: "Add staff", href: "/employees/new" },
    { done: (al.count ?? 0) > 0, label: `Give everyone their ${year} leave`, href: "/leave/policy" },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <Section title="Set up HR" right={<span className="text-cx-text-2">{steps.filter((s) => s.done).length} of {steps.length} done</span>} flush>
      <ol className="divide-y divide-cx-line">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-3 px-5 py-3 text-[14px]">
            <span className="flex items-center gap-3"><Pic name={picOf(s.href)} size={34} />{s.label}</span>
            {s.done ? <Chip tone="ok">Done</Chip> : <Link href={s.href} className={btnPrimary}>Start</Link>}
          </li>
        ))}
      </ol>
    </Section>
  );
}
