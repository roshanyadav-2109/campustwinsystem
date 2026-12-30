import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST, fmtDate, fmtTime } from "@/lib/format";
import { DAY_STATUS_LABEL, daysBetween, dow, fmtMinutes, fmtN, monthEnd, monthLabel, monthStart, shiftMonth, fmtClock, num } from "@/lib/time";
import { PageHeader, Kpi, btnPrimary, btnGhost, btnQuiet, inputCls, labelCls, Chip } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { checkIn, checkOut } from "../actions";
import { requestFix, cancelFix } from "../time-actions";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/panel";
import { Pic } from "@/components/pic";
import { FocusOn } from "@/components/auto-submit";

export const metadata = { title: "Attendance" };

const FIX_TONE = { pending: "warn", approved: "ok", rejected: "bad", cancelled: "off" } as const;
const FIX_LABEL: Record<string, string> = { pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" };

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

  const inNow = !!todayRow?.check_in && !todayRow.check_out, later = m1 < today.slice(0, 8) + "01";
  const box = { ok: "bg-[#d5f5e3]", warn: "bg-[#ffe9c9]", bad: "bg-[#ffdbe1]", off: "bg-[#eef0f5]" };
  const step = "edge flex h-9 w-9 items-center justify-center rounded-md hover:bg-cx-hover";
  const paid = num(mine?.paid_leave_days), unpaid = num(mine?.lwp_days);

  return (
    <div>
      <PageHeader title="Attendance">
        <Panel key={fixDay || "blank"} start={!!fixDay} button="Correct a day" title="Correct a day" className={btnGhost}>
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
                <select required id="fx-status" name="status" className={inputCls} defaultValue="present">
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
        </Panel>
      </PageHeader>

      {waiting > 0 && (
        <Link href="/approvals" className="edge mb-3 flex items-center gap-4 rounded-xl bg-white px-5 py-3 hover:border-cx-main">
          <Pic name="approve" size={48} /><b className="flex-1 text-[15px] font-semibold">{waiting} waiting for you</b><Icon name="chevron-right" size={16} />
        </Link>
      )}

      <section aria-label="Today" className="edge mb-3 flex flex-wrap items-center gap-4 rounded-xl bg-white px-5 py-4 max-sm:gap-3">
        <Pic name="clock" size={72} />
        <div className="min-w-0 flex-1">
          <p className="text-[18px] font-semibold tracking-[-0.01em]">{!todayRow?.check_in ? "Not checked in" : inNow ? "You are in" : "Done for today"}</p>
          {todayRow?.check_in ? <p className="text-[13.5px] text-cx-text-2">In at <b className="font-semibold text-cx-text">{fmtTime(todayRow.check_in)}</b>{todayRow.check_out && <>, out at <b className="font-semibold text-cx-text">{fmtTime(todayRow.check_out)}</b></>}</p>
            : shiftToday?.start_time && <p className="text-[13.5px] text-cx-text-2">Work hours {fmtClock(shiftToday.start_time)} to {fmtClock(shiftToday.end_time)}</p>}
        </div>
        {!todayRow?.check_in ? <ActionForm action={checkIn} className="max-sm:w-full"><Submit className={`${btnPrimary} !h-12 !px-8 !text-[15px] max-sm:w-full`} pending="Checking in">Check in</Submit></ActionForm>
          : <ActionForm action={checkOut} className="max-sm:w-full"><Submit className={`${btnGhost} !h-12 !px-8 !text-[15px] max-sm:w-full`} pending="Checking out">{todayRow.check_out ? "Check out again" : "Check out"}</Submit></ActionForm>}
      </section>

      <div className="mb-3 grid grid-cols-2 gap-3 max-sm:gap-2 xl:grid-cols-4">
        <Kpi label="Days worked" value={<>{fmtN(mine?.present_days)}{mine && <span className="ml-1.5 text-[13px] font-normal tracking-normal text-cx-text-2">of {mine.working_days}</span>}</>} pic="calendar" />
        <Kpi label="Days late" value={mine?.late_days ?? 0} pic="clock" />
        <Kpi label="Paid leave" value={fmtN(paid)} pic="leave" />
        <Kpi label="Unpaid leave" value={fmtN(unpaid)} pic="out" />
      </div>

      <section aria-label={monthLabel(m1)} className="edge mb-3 rounded-xl bg-white p-5 max-sm:p-3">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold tracking-[-0.01em]">{monthLabel(m1)}</h2>
          <span className="flex gap-2">
            <Link href={`/attendance?month=${shiftMonth(m1, -1).slice(0, 7)}`} aria-label="Earlier month" className={step}><Icon name="chevron-left" size={16} /></Link>
            {later && <Link href={`/attendance?month=${shiftMonth(m1, 1).slice(0, 7)}`} aria-label="Later month" className={step}><Icon name="chevron-right" size={16} /></Link>}
          </span>
        </div>
        <ul className="grid grid-cols-7 gap-2 max-sm:gap-1">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <li key={d} aria-hidden="true" className="pb-1 text-center text-[13px] text-cx-text-2">{d}</li>)}
          {cells.map((day, i) => {
            if (!day) return <li key={i} aria-hidden="true" />;
            const c = cellInfo(day);
            const cls = `flex h-[76px] min-w-0 flex-col rounded-lg px-2.5 py-2 max-sm:h-[52px] max-sm:items-center max-sm:justify-center max-sm:px-0 ${c.label ? box[c.tone] : "bg-[#f8f9fb] text-cx-muted"} ${day === today ? "ring-2 ring-cx-main" : ""}`;
            const body = (
              <>
                <span className="flex w-full items-center justify-between max-sm:justify-center"><b className="text-[15px] font-semibold tabular-nums">{Number(day.slice(8))}</b>{(c.tone === "ok" || c.tone === "bad") && c.label && <Icon name={c.tone === "ok" ? "check" : "x"} size={13} className={`max-sm:hidden ${c.tone === "ok" ? "text-[#0f7f50]" : "text-[#c1223f]"}`} />}</span>
                {c.label && <span className="mt-auto w-full truncate text-[13px] max-sm:sr-only">{c.label}</span>}
                {c.sub && <span className="w-full truncate text-[12px] text-cx-text-2 max-sm:sr-only">{c.sub}</span>}
              </>
            );
            // A missing or absent past day opens the form already filled in for it.
            return <li key={day}>{c.tone === "bad" && day <= today ? <Link href={`/attendance?month=${m1.slice(0, 7)}&fix=${day}`} title="Correct this day" className={`${cls} hover:ring-2 hover:ring-[#ef4a5f]`}>{body}</Link> : <span className={cls} title={c.label || undefined}>{body}</span>}</li>;
          })}
        </ul>
        <p className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-[13px]">
          {([["ok", "Present"], ["warn", "Half day or waiting"], ["bad", "Absent or not marked"], ["off", "Holiday or leave"]] as const).map(([t, w]) => <span key={t} className="flex items-center gap-2"><i aria-hidden="true" className={`h-3.5 w-3.5 rounded-[4px] ${box[t]}`} />{w}</span>)}
        </p>
      </section>

      {!!fixes.data?.length && (
        <section>
          <h2 className="mb-2.5 mt-6 text-[16px] font-semibold tracking-[-0.01em]">Corrections I asked for</h2>
          <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(290px,1fr))]">
            {fixes.data.map((r) => (
              <li key={r.id} className="edge flex flex-col gap-1 rounded-xl bg-white px-5 py-4 text-[13.5px]">
                <span className="mb-1 flex items-center justify-between gap-3"><b className="text-[15px] font-semibold">{fmtDate(r.day)}</b><Chip tone={FIX_TONE[r.status as keyof typeof FIX_TONE] ?? "off"}>{FIX_LABEL[r.status] ?? r.status}</Chip></span>
                <span>{DAY_STATUS_LABEL[r.new_status] ?? r.new_status}{r.in_time ? `, in ${fmtClock(r.in_time)}` : ""}{r.out_time ? `, out ${fmtClock(r.out_time)}` : ""}</span>
                <span className="text-cx-text-2">{r.reason}</span>
                {r.decision_note && <span className="text-cx-text-2">Reply: {r.decision_note}</span>}
                {r.status === "pending" && <ActionForm action={cancelFix} className="mt-1"><input type="hidden" name="id" value={r.id} /><Submit className={btnQuiet} pending="Cancelling">Cancel</Submit></ActionForm>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
