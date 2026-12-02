import Link from "next/link";
import { getCtx } from "@/lib/context";
import { todayIST, fmtShort, fmtTime, fmtDays } from "@/lib/format";
import { loose } from "@/lib/loose";
import { leaveStartMonth, leaveYearOf } from "@/lib/time";
import { monthLabel } from "@/lib/payroll";
import { PageHeader, Section, Kpi, kpiStrip, Empty, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { HrDashboard } from "@/components/hr-dashboard";
import { checkIn, checkOut } from "../actions";

export const metadata = { title: "Home" };

export default async function Home() {
  const { db, org, employeeId, isAdmin, isManager, roles } = await getCtx();
  const today = todayIST();
  // HR roles get headcount, leave today and one approvals total from the HR dashboard above; the
  // strip below then adds only what it lacks. Other approvers count what waits for them, by the
  // same rule as the Approvals inbox.
  const hrRole = roles.some((r) => ["owner", "hr_head", "hr_exec"].includes(r));
  const approverOnly = (isAdmin || isManager) && !hrRole;

  const [me, att, balances, pending, staff, presentToday, onLeave, slip] = await Promise.all([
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
  ]);

  // First name, skipping titles such as Dr. or Mrs.
  const name = me.data?.full_name?.split(/\s+/).find((w) => !/^(dr|mr|mrs|ms|miss|prof|shri|smt|sri)\.?$/i.test(w));
  const a = att.data;
  const paidTypes = (balances.data ?? []).filter((b) => b.is_paid);
  const approver = isAdmin || isManager;

  return (
    <div>
      <PageHeader title={name ? `Hello, ${name}` : "Home"} sub={fmtShort(today)} />

      <HrDashboard checkedIn={approver && hrRole ? presentToday.count ?? 0 : undefined} />

      {approverOnly && (
        <div className={kpiStrip}>
          <Kpi label="Employees" value={staff.count ?? 0} href="/employees" />
          <Kpi label="Checked in today" value={presentToday.count ?? 0} href="/register" />
          <Kpi label="On leave today" value={onLeave.count ?? 0} href="/leave/team" />
          <Kpi label="Waiting for you" value={pending.count ?? 0} sub="leave, fixes, comp-off" href="/approvals" />
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {employeeId ? (
          <Section title="Today">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-[14px] text-cx-text-2">
                {!a?.check_in && "You have not checked in yet."}
                {a?.check_in && !a.check_out && <>Checked in at <b className="font-semibold text-cx-text">{fmtTime(a.check_in)}</b></>}
                {a?.check_in && a.check_out && <>Checked in at <b className="font-semibold text-cx-text">{fmtTime(a.check_in)}</b>, out at <b className="font-semibold text-cx-text">{fmtTime(a.check_out)}</b></>}
              </div>
              {!a?.check_in && <ActionForm action={checkIn}><Submit className={btnPrimary} pending="Checking in">Check in</Submit></ActionForm>}
              {a?.check_in && !a.check_out && <ActionForm action={checkOut}><Submit className={btnGhost} pending="Checking out">Check out</Submit></ActionForm>}
            </div>
          </Section>
        ) : (
          <Section title="Your access">
            <p className="text-[14px] text-cx-text-2">You manage HR for {org.name}. You are not listed as an employee here, so attendance and personal leave are hidden. Add yourself under Employees with your sign-in email to use them.</p>
          </Section>
        )}

        {employeeId && (
          <Section title="My leave balance" right={<Link href="/leave" className={linkCls}>Apply for leave</Link>} flush>
            {paidTypes.length ? (
              <ul className="divide-y divide-cx-line">
                {paidTypes.map((t) => (
                  <li key={t.leave_type_id} className="flex items-center justify-between px-5 py-2.5 text-[14px]">
                    <span className="text-cx-text">{t.name}</span>
                    <span className="tabular-nums text-cx-text-2">{fmtDays(Number(t.remaining ?? 0))}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>No leave types are set up yet.</Empty>}
          </Section>
        )}

        {employeeId && (
          <Section title="Latest payslip" right={<Link href="/payslips" className={linkCls}>All payslips</Link>}>
            {slip.data ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
                <span className="text-cx-text">{monthLabel(slip.data.month)}</span>
                <Link href={`/print/payslip/${slip.data.payslip_id}`} className={btnGhost}>Open payslip</Link>
              </div>
            ) : <p className="text-[13.5px] text-cx-muted">No payslip yet. It appears here once a month&apos;s payroll is approved.</p>}
          </Section>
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
    { done: (d.count ?? 0) > 0, label: "Add departments and designations", href: "/organisation" },
    { done: (t.count ?? 0) > 0, label: "Set up leave types", href: "/leave/policy" },
    { done: (e.count ?? 0) > 0, label: "Add employees", href: "/employees/new" },
    { done: (al.count ?? 0) > 0, label: `Give everyone their ${year} leave`, href: "/leave/policy" },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <Section title="Set up HR" desc={`${steps.filter((s) => s.done).length} of ${steps.length} done`} flush>
      <ol className="divide-y divide-cx-line">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-3 px-5 py-3 text-[14px]">
            <span className={s.done ? "text-cx-muted line-through" : "text-cx-text"}>{s.label}</span>
            {!s.done && <Link href={s.href} className={linkCls}>Start</Link>}
          </li>
        ))}
      </ol>
    </Section>
  );
}
