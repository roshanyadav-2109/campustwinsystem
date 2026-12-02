import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fmtDate, fmtTime } from "@/lib/format";
import { DAY_STATUS_LABEL, daysBetween, dow, fmtMinutes, fmtN, monthEnd, monthLabel, monthStart, shiftMonth, fmtClock, num } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, btnPrimary, btnGhost, btnQuiet, inputCls, labelCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { checkIn, checkOut } from "../actions";
import { requestFix, cancelFix } from "../time-actions";
import { FocusOn } from "@/components/auto-submit";

export const metadata = { title: "Attendance" };

const FIX_TONE = { pending: "warn", approved: "ok", rejected: "bad", cancelled: "off" } as const;
const FIX_LABEL: Record<string, string> = { pending: "Waiting for approval", approved: "Approved", rejected: "Declined", cancelled: "Cancelled" };

export default async function MyAttendance({ searchParams }: { searchParams: Promise<{ month?: string; fix?: string }> }) {
  const { db, org, employeeId, isAdmin } = await getCtx();
  if (!employeeId) redirect("/home");
  const today = todayIST();
  const sp = await searchParams;
  const m1 = monthStart(sp.month, today);
  const m2 = monthEnd(m1);
  const days = daysBetween(m1, m2);

  const [att, plan, summary, fixes, inbox, nowRow] = await Promise.all([
    db.from("attendance").select("day, check_in, check_out, status, source, late_minutes, early_exit_minutes, worked_minutes")
      .eq("employee_id", employeeId).gte("day", m1).lte("day", m2),
    db.rpc("employee_plan", { p_org: org.id, p_employee: employeeId, p_from: m1, p_to: m2 }),
    db.rpc("attendance_summary", { p_org: org.id, p_month: m1 }),
    db.from("regularisation").select("id, day, in_time, out_time, new_status, reason, status, decision_note")
      .eq("employee_id", employeeId).order("created_at", { ascending: false }).limit(15),
    db.rpc("approval_inbox", { p_org: org.id }),
    // Today's row by shift day: a night shift keeps showing the shift that began last evening until it is over.
    loose(db).rpc("my_today", { p_org: org.id }),
  ]);
  const byDay = new Map((att.data ?? []).map((a) => [a.day, a]));
  const planBy = new Map((plan.data ?? []).map((p) => [p.day, p]));
  const mine = (summary.data ?? []).find((s) => s.employee_id === employeeId);
  const nr = nowRow.data?.[0] as { day: string; check_in: string | null; check_out: string | null } | undefined;
  const todayRow = nr ? { check_in: nr.check_in, check_out: nr.check_out } : undefined;
  const waiting = (inbox.data ?? []).length;
  const shiftToday = planBy.get(nr?.day ?? today);
  // A tapped day on the calendar fills in the fix form: the day and that day's shift times.
  const fixDay = sp.fix && /^\d{4}-\d{2}-\d{2}$/.test(sp.fix) && sp.fix <= today ? sp.fix : "";
  const fixPlan = fixDay ? planBy.get(fixDay) : undefined;
  const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");

  // Calendar cells, weeks starting on Monday.
  const lead = (dow(m1) + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);

  function cellInfo(day: string): { label: string; tone: "ok" | "warn" | "bad" | "off"; sub?: string } {
    const a = byDay.get(day);
    const p = planBy.get(day);
    if (a) {
      const base = DAY_STATUS_LABEL[a.status] ?? a.status;
      const tone = a.status === "present" || a.status === "on_duty" ? "ok" : a.status === "absent" ? "bad" : a.status === "half_day" ? "warn" : "off";
      return { label: base, tone, sub: a.late_minutes ? `Late ${fmtMinutes(a.late_minutes)}` : a.check_in ? fmtTime(a.check_in) : undefined };
    }
    if (p?.leave_code) return { label: `${p.leave_code}${p.leave_status === "pending" ? "?" : ""}`, tone: p.leave_status === "pending" ? "warn" : "off", sub: Number(p.leave_fraction) < 1 ? "half" : undefined };
    if (p?.plan === "holiday") return { label: "Holiday", tone: "off", sub: p.holiday_name ?? undefined };
    if (p?.plan === "week_off") return { label: "Week-off", tone: "off" };
    if (!p) return { label: "", tone: "off" };
    return day < today ? { label: "No record", tone: "bad" } : { label: "", tone: "off" };
  }

  return (
    <div>
      <PageHeader title="Attendance" sub={monthLabel(m1)}>
        {!todayRow?.check_in && <ActionForm action={checkIn}><Submit className={btnPrimary} pending="Checking in">Check in</Submit></ActionForm>}
        {todayRow?.check_in && <ActionForm action={checkOut}><Submit className={btnGhost} pending="Checking out">{todayRow.check_out ? "Check out again" : "Check out"}</Submit></ActionForm>}
        <Link href={`/attendance?month=${shiftMonth(m1, -1).slice(0, 7)}`} className={btnGhost}>Earlier</Link>
        {m1 < today.slice(0, 8) + "01" && <Link href={`/attendance?month=${shiftMonth(m1, 1).slice(0, 7)}`} className={btnGhost}>Later</Link>}
      </PageHeader>

      {waiting > 0 && (
        <p className="mb-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">
          {waiting} request{waiting === 1 ? " is" : "s are"} waiting for your decision. <Link href="/approvals" className="font-medium text-cx-link hover:underline">Open approvals</Link>
        </p>
      )}

      <div className={kpiStrip}>
        <Kpi label="Today" value={todayRow?.check_in ? fmtTime(todayRow.check_in) : "Not checked in"}
          sub={todayRow?.check_out ? `out at ${fmtTime(todayRow.check_out)}` : shiftToday?.start_time ? `Shift ${fmtClock(shiftToday.start_time)} to ${fmtClock(shiftToday.end_time)}` : undefined} />
        <Kpi label="Days worked" value={fmtN(mine?.present_days)} sub={mine ? `of ${mine.working_days} working days` : undefined} />
        <Kpi label="Late arrivals" value={mine?.late_days ?? 0} />
        <Kpi label="Leave and unpaid days" value={`${fmtN(num(mine?.paid_leave_days))} / ${fmtN(num(mine?.lwp_days))}`} sub="paid / unpaid" />
      </div>

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section title={monthLabel(m1)} flush>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] table-fixed border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-cx-line text-left text-cx-muted">
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <th key={d} scope="col" className="px-2 py-2 font-medium">{d}</th>)}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: cells.length / 7 }, (_, w) => (
                  <tr key={w} className="divide-x divide-cx-line border-b border-cx-line last:border-0">
                    {cells.slice(w * 7, w * 7 + 7).map((day, i) => {
                      if (!day) return <td key={i} className="h-16 bg-cx-side/40" />;
                      const c = cellInfo(day);
                      const body = (
                        <>
                          <div className="flex items-center justify-between text-cx-text-2"><span className="tabular-nums">{Number(day.slice(8))}</span></div>
                          {c.label && <div className="mt-1"><Status tone={c.tone}>{c.label}</Status></div>}
                          {c.sub && <div className="truncate text-[11.5px] text-cx-muted">{c.sub}</div>}
                        </>
                      );
                      // A missing or absent past day opens the fix form already filled in for it.
                      const fixable = c.tone === "bad" && day <= today;
                      return (
                        <td key={day} className={`h-16 align-top ${fixable ? "p-0" : "px-2 py-1.5"} ${day === fixDay ? "bg-cx-sel" : day === today ? "bg-cx-sel" : ""}`}>
                          {fixable ? (
                            <Link href={`/attendance?month=${m1.slice(0, 7)}&fix=${day}#fix`} title="Ask for a fix for this day" className="block h-full px-2 py-1.5 hover:bg-cx-raised">{body}</Link>
                          ) : body}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <div className="space-y-4">
          <div id="fix" className="scroll-mt-28" />
          <Section title="Ask for a fix">
            <p className="mb-3 text-[13px] text-cx-muted">Forgot to punch, or worked away from the office? Tap a day marked No record or Absent to fill this in. Your approver decides, and the day is corrected.</p>
            <ActionForm key={fixDay || "blank"} action={requestFix} reset className="space-y-3">
              <div>
                <label htmlFor="fx-day" className={labelCls}>Day</label>
                <input id="fx-day" name="day" type="date" required max={today} defaultValue={fixDay} className={inputCls} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="fx-in" className={labelCls}>In</label><input id="fx-in" name="in_time" type="time" defaultValue={hhmm(fixPlan?.start_time)} className={inputCls} /></div>
                <div><label htmlFor="fx-out" className={labelCls}>Out</label><input id="fx-out" name="out_time" type="time" defaultValue={hhmm(fixPlan?.end_time)} className={inputCls} /></div>
              </div>
              <div>
                <label htmlFor="fx-status" className={labelCls}>It should show as</label>
                <select id="fx-status" name="status" className={inputCls} defaultValue="present">
                  <option value="present">Present</option><option value="half_day">Half day</option><option value="on_duty">On duty (away on work)</option>
                </select>
              </div>
              <div>
                <label htmlFor="fx-why" className={labelCls}>Reason</label>
                <textarea id="fx-why" name="reason" required rows={2} maxLength={300} className={inputCls} />
                {fixDay && <FocusOn id="fx-why" />}
              </div>
              <Submit className={btnPrimary} pending="Sending">Send for approval</Submit>
            </ActionForm>
          </Section>
        </div>
      </div>

      <Section title="My requests for fixes" flush>
        {fixes.data?.length ? (
          <Table head={[{ label: "Day" }, { label: "Asked for" }, { label: "Status" }, { label: "" }]}>
            {fixes.data.map((r) => (
              <tr key={r.id}>
                <td className={td}><span className="text-cx-text">{fmtDate(r.day)}</span><div className="text-[12.5px] text-cx-muted">{r.reason}</div></td>
                <td className={td}>{DAY_STATUS_LABEL[r.new_status] ?? r.new_status}{r.in_time ? `, in ${fmtClock(r.in_time)}` : ""}{r.out_time ? `, out ${fmtClock(r.out_time)}` : ""}</td>
                <td className={td}>
                  <Status tone={FIX_TONE[r.status as keyof typeof FIX_TONE] ?? "off"}>{FIX_LABEL[r.status] ?? r.status}</Status>
                  {r.decision_note && <div className="text-[12.5px] text-cx-muted">{r.decision_note}</div>}
                </td>
                <td className={`${td} text-right`}>
                  {r.status === "pending" && (
                    <ActionForm action={cancelFix}><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Cancelling">Cancel</Submit></ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No requests yet.</Empty>}
      </Section>

      {isAdmin && (
        <p className="mt-4 text-[13px] text-cx-muted">
          Set-up: <Link href="/attendance/shifts" className="text-cx-link hover:underline">shifts and rosters</Link>,{" "}
          <Link href="/attendance/import" className="text-cx-link hover:underline">import punches</Link>,{" "}
          <Link href="/attendance/qr" className="text-cx-link hover:underline">gate codes</Link>.
        </p>
      )}
    </div>
  );
}
