import Link from "next/link";
import { requireApprover } from "@/lib/context";
import { todayIST, addDays, fmtShort, fmtTime } from "@/lib/format";
import { DAY_STATUS_LABEL as ATTENDANCE_LABEL, fmtMinutes } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, inputBase, btnGhost, btnPrimary, Kpi, kpiStrip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { markAttendance, markRestPresent } from "../actions";
import { AutoSubmit } from "@/components/auto-submit";
import { loose } from "@/lib/loose";

export const metadata = { title: "Attendance register" };

export default async function Register({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { db, org, isAdmin } = await requireApprover();
  const today = todayIST();
  const asked = (await searchParams).day;
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;

  const [people, marks, leave, plans] = await Promise.all([
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).neq("status", "left").order("full_name"),
    db.from("attendance").select("employee_id, status, check_in, check_out, source, late_minutes").eq("org_id", org.id).eq("day", day),
    db.from("leave_request").select("employee_id").eq("org_id", org.id).eq("status", "approved").lte("from_date", day).gte("to_date", day),
    // Each person's plan for the day (work, holiday or week-off by their own shift and calendar).
    loose(db).rpc("register_day_plan", { p_org: org.id, p_day: day }),
  ]);
  const planOf = new Map(((plans.data ?? []) as { employee_id: number; plan: string; holiday_name: string | null }[]).map((p) => [p.employee_id, p]));
  const expected = (id: number) => (planOf.get(id)?.plan ?? "work") === "work";
  const holidayName = ((plans.data ?? []) as { holiday_name: string | null }[]).find((p) => p.holiday_name)?.holiday_name ?? null;
  const mark = new Map((marks.data ?? []).map((m) => [m.employee_id, m]));
  const onLeave = new Set((leave.data ?? []).map((l) => l.employee_id));
  const list = people.data ?? [];
  const present = (marks.data ?? []).filter((m) => m.status === "present" || m.status === "half_day").length;
  // Only people expected at work count as not marked; a week-off or holiday is not a gap.
  const notMarked = list.filter((p) => expected(p.id) && !mark.has(p.id) && !onLeave.has(p.id)).length;
  const nobodyExpected = list.length > 0 && !list.some((p) => expected(p.id));

  return (
    <div>
      <PageHeader title="Attendance register" sub={holidayName ? `${fmtShort(day)}, holiday: ${holidayName}` : fmtShort(day)}>
        <Link href="/register/month" className={btnGhost}>Monthly summary</Link>
        <Link href={`/register?day=${addDays(day, -1)}`} className={btnGhost}>Previous day</Link>
        {day < today && <Link href={`/register?day=${addDays(day, 1)}`} className={btnGhost}>Next day</Link>}
        <form className="flex items-center gap-2">
          <label htmlFor="day" className="sr-only">Date</label>
          <input id="day" name="day" type="date" defaultValue={day} max={today} className={`${inputBase} w-auto`} />
          <AutoSubmit />
          <noscript><button className={btnGhost}>Open</button></noscript>
        </form>
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="Employees" value={list.length} />
        <Kpi label="Present" value={present} />
        <Kpi label="On approved leave" value={onLeave.size} />
        <Kpi label="Not marked" value={notMarked} />
      </div>

      {nobodyExpected && (
        <p className="mb-4 rounded-[10px] border border-cx-line bg-cx-card px-5 py-3 text-[13.5px] text-cx-text-2">
          {holidayName ? `Holiday: ${holidayName}. Nobody is expected at work.` : "Week-off: nobody expected today."} Mark anyone who came in below.
        </p>
      )}

      {isAdmin && notMarked > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-cx-line bg-cx-card px-5 py-3">
          <p className="text-[13.5px] text-cx-text-2">
            {notMarked} not marked yet. Mark them present in one go, then change only the few who were not: each change saves as soon as you pick it.
          </p>
          <ActionForm action={markRestPresent}>
            <input type="hidden" name="day" value={day} />
            <Submit className={btnPrimary} pending="Marking">Mark the rest present</Submit>
          </ActionForm>
        </div>
      )}

      <Section flush>
        {list.length ? (
          <Table head={[{ label: "Employee" }, { label: "Status" }, { label: "In" }, { label: "Out" }, ...(isAdmin ? [{ label: "Mark" }] : [])]}>
            {list.map((p) => {
              const m = mark.get(p.id);
              const pl = planOf.get(p.id);
              const status = m ? ATTENDANCE_LABEL[m.status] ?? m.status : onLeave.has(p.id) ? "On approved leave"
                : pl?.plan === "holiday" ? "Holiday" : pl?.plan === "week_off" ? "Week-off" : "Not marked";
              return (
                <tr key={p.id}>
                  <td className={td}><span className="font-medium text-cx-text">{p.full_name}</span> <span className="text-cx-faint">{p.code}</span></td>
                  <td className={td}>{status}{m?.source === "self" && <span className="text-cx-faint">, self</span>}{m && m.late_minutes > 0 && <span className="text-cx-faint">, late {fmtMinutes(m.late_minutes)}</span>}</td>
                  <td className={`${td} tabular-nums`}>{fmtTime(m?.check_in)}</td>
                  <td className={`${td} tabular-nums`}>{fmtTime(m?.check_out)}</td>
                  {isAdmin && (
                    <td className={td}>
                      <ActionForm action={markAttendance} className="flex min-h-9 items-center gap-2">
                        <input type="hidden" name="employee_id" value={p.id} />
                        <input type="hidden" name="day" value={day} />
                        <label htmlFor={`s-${p.id}`} className="sr-only">Status for {p.full_name}</label>
                        <select id={`s-${p.id}`} name="status" defaultValue={m?.status ?? ""} className={`${inputBase} w-auto py-1`}>
                          {!m && <option value="" disabled>Choose</option>}
                          {Object.entries(ATTENDANCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          {m && <option value="clear">Clear</option>}
                        </select>
                        <AutoSubmit status />
                        <noscript><Submit className={btnGhost} pending="Saving">Save</Submit></noscript>
                      </ActionForm>
                    </td>
                  )}
                </tr>
              );
            })}
          </Table>
        ) : <Empty>No employees yet.</Empty>}
      </Section>
    </div>
  );
}
