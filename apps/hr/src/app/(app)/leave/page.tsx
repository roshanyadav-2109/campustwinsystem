import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { todayIST, fmtDate, fmtDays, LEAVE_STATUS_LABEL } from "@/lib/format";
import { fmtN } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { LeaveCards } from "@/components/leave-cards";
import { Panel } from "@/components/panel";
import { Icon } from "@/components/icons";
import { Pic } from "@/components/pic";
import { Avatar } from "@/components/people/avatar";
import { leavePic } from "@/lib/leave-pic";
import { applyLeave, cancelLeave } from "../actions";
import { shortenLeave } from "../conditions-actions";
import { requestCompOff, cancelCompOff } from "../time-actions";

export const metadata = { title: "My leave" };

const TONE = { pending: "warn", approved: "ok", rejected: "bad", cancelled: "off" } as const;

export default async function MyLeave() {
  const { db, org, employeeId } = await getCtx();
  if (!employeeId) redirect("/home");
  const today = todayIST();

  const [types, balances, requests, comp, away] = await Promise.all([
    db.from("leave_type").select("id, code, name, is_paid, half_day_allowed, is_comp_off").eq("org_id", org.id).eq("active", true).order("name"),
    db.rpc("leave_balances", { p_org: org.id, p_employee: employeeId }),
    db.from("leave_request").select("id, leave_type_id, from_date, to_date, days, reason, status, decision_note")
      .eq("employee_id", employeeId).order("from_date", { ascending: false }).limit(50),
    db.from("comp_off").select("id, worked_on, days, reason, status").eq("employee_id", employeeId).order("created_at", { ascending: false }).limit(10),
    db.rpc("away_today", { p_org: org.id }),
  ]);
  const bal = balances.data ?? [];
  const allowed = new Set(bal.map((b) => b.leave_type_id));
  const usable = (types.data ?? []).filter((t) => allowed.has(t.id));
  const typeName = new Map((types.data ?? []).map((t) => [t.id, t.name]));
  const left = new Map(bal.map((b) => [b.leave_type_id, b.remaining]));
  const hasComp = (types.data ?? []).some((t) => t.is_comp_off);
  const awayList = away.data ?? [];
  // The type asked for last time comes up first (most people take the same kind of leave again).
  const lastType = (requests.data ?? []).map((r) => r.leave_type_id).find((id) => usable.some((t) => t.id === id));

  return (
    <div>
      <PageHeader title="My leave">
        {usable.length > 0 && <Panel button={<><Icon name="plus" size={16} />Apply for leave</>} title="Apply for leave" className={btnPrimary}>
            <ActionForm action={applyLeave} reset className="space-y-3">
              <fieldset>
                <legend className={labelCls}>Which leave?<span className="text-cx-bad" aria-hidden="true"> *</span></legend>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {usable.map((t) => (
                    <label key={t.id} className="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-cx-edge bg-white px-2 py-3 text-center text-[13.5px] hover:bg-cx-hover has-[:checked]:border-cx-main has-[:checked]:bg-cx-sel has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cx-main/40">
                      <input type="radio" name="leave_type_id" value={t.id} required defaultChecked={t.id === lastType} className="sr-only" />
                      <Pic name={leavePic(t.name)} size={44} />{t.name}<span className="text-[12.5px] text-cx-text-2">{t.is_paid ? `${fmtN(left.get(t.id))} left` : "Unpaid"}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="from_date" className={labelCls}>First day</label>
                  <input id="from_date" name="from_date" type="date" required className={inputCls} min={`${Number(today.slice(0, 4)) - 1}-01-01`} />
                </div>
                <div>
                  <label htmlFor="to_date" className={labelCls}>Last day </label>
                  <input required id="to_date" name="to_date" type="date" className={inputCls} min={`${Number(today.slice(0, 4)) - 1}-01-01`} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2">
                <input type="checkbox" name="half_day" className="h-4 w-4 accent-cx-text" /> Half day (one date only)
              </label>
              <div>
                <label htmlFor="reason" className={labelCls}>Reason</label>
                <textarea id="reason" name="reason" required maxLength={500} rows={2} className={inputCls} />
              </div>
              <p className="text-[12.5px] text-cx-muted">Holidays and week-offs in between usually do not count.</p>
              <Submit className={btnPrimary} pending="Sending">Send for approval</Submit>
            </ActionForm>
        </Panel>}
      </PageHeader>

      {bal.length ? <LeaveCards items={bal} /> : <section className="edge rounded-xl"><Empty pic="leave">No leave types yet. Ask HR.</Empty></section>}

      <div className={`my-3 grid items-start gap-3 ${hasComp && awayList.length ? "lg:grid-cols-[minmax(0,1fr)_380px]" : ""}`}>
        {hasComp && (
            <Section title="Day off for extra work" desc="Worked on a holiday or week-off? Ask for a day off." flush>
              <div className="p-5">
                <ActionForm action={requestCompOff} reset className="grid gap-3 sm:grid-cols-[150px_110px_minmax(0,1fr)_auto] sm:items-end">
                  <div><label htmlFor="co-day" className={labelCls}>Day worked</label><input id="co-day" name="day" type="date" required max={today} className={inputCls} /></div>
                  <div>
                    <label htmlFor="co-days" className={labelCls}>Days</label>
                    <select required id="co-days" name="days" className={inputCls} defaultValue="1"><option value="1">1 day</option><option value="0.5">Half a day</option></select>
                  </div>
                  <div><label htmlFor="co-why" className={labelCls}>What you did</label><input id="co-why" name="reason" required maxLength={300} className={inputCls} /></div>
                  <Submit className={btnPrimary} pending="Sending">Ask for a day off</Submit>
                </ActionForm>
              </div>
              {comp.data?.length ? (
                <Table head={[{ label: "Day" }, { label: "Days", right: true }, { label: "Status" }, { label: "" }]}>
                  {comp.data.map((c) => (
                    <tr key={c.id}>
                      <td className={td}><span className="text-cx-text">{fmtDate(c.worked_on)}</span><div className="text-[12.5px] text-cx-muted">{c.reason}</div></td>
                      <td className={`${td} text-right tabular-nums`}>{fmtN(c.days)}</td>
                      <td className={td}><Status tone={TONE[c.status as keyof typeof TONE] ?? "off"}>{LEAVE_STATUS_LABEL[c.status] ?? c.status}</Status></td>
                      <td className={`${td} text-right`}>{c.status === "pending" && <ActionForm action={cancelCompOff}><input type="hidden" name="id" value={c.id} /><Submit className={btnQuiet}>Cancel</Submit></ActionForm>}</td>
                    </tr>
                  ))}
                </Table>
              ) : null}
            </Section>
          )}
        {awayList.length > 0 && (
          <Section title="Away today">
            <ul className="space-y-3">
              {awayList.slice(0, 12).map((a) => (
                <li key={a.employee_id} className="flex items-center gap-3 text-[13.5px]">
                  <Avatar id={a.employee_id} name={a.full_name} has={false} size={36} />
                  <span className="min-w-0"><span className="block truncate font-medium">{a.full_name}</span><span className="block truncate text-[12.5px] text-cx-text-2">{Number(a.fraction) < 1 ? "Half day" : `Back after ${fmtDate(a.until)}`}</span></span>
                </li>
              ))}
            </ul>
            {awayList.length > 12 && <p className="mt-3 text-[13px] text-cx-text-2">{awayList.length - 12} more</p>}
          </Section>
        )}
      </div>

      <Section title="My requests" flush>
        {requests.data?.length ? (
          <Table head={[{ label: "Dates" }, { label: "Type" }, { label: "Days", right: true }, { label: "Status" }, { label: "" }]}>
            {requests.data.map((r) => {
              const canCancel = r.status === "pending" || (r.status === "approved" && r.from_date > today);
              return (
                <tr key={r.id}>
                  <td className={td}>
                    <span className="flex items-center gap-3"><Pic name={leavePic(typeName.get(r.leave_type_id) ?? "")} size={34} /><span><span className="text-cx-text">{fmtDate(r.from_date)}{r.to_date !== r.from_date && ` to ${fmtDate(r.to_date)}`}</span>
                    <span className="block text-[12.5px] text-cx-muted">{r.reason}</span></span></span>
                  </td>
                  <td className={td}>{typeName.get(r.leave_type_id) ?? "Leave"}</td>
                  <td className={`${td} text-right tabular-nums`}>{Number(r.days)}</td>
                  <td className={td}>
                    <Status tone={TONE[r.status as keyof typeof TONE] ?? "off"}>{LEAVE_STATUS_LABEL[r.status] ?? r.status}</Status>
                    {r.decision_note && <div className="text-[12.5px] text-cx-muted">{r.decision_note}</div>}
                  </td>
                  <td className={`${td} text-right`}>
                    {canCancel && (
                      <ActionForm action={cancelLeave}>
                        <input type="hidden" name="id" value={r.id} />
                        <Submit className={btnGhost} pending="Cancelling">Cancel</Submit>
                      </ActionForm>
                    )}
                    {r.status === "approved" && r.from_date <= today && r.to_date > today && (
                      <ActionForm action={shortenLeave} className="mt-1 flex flex-wrap items-center justify-end gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="last_day" value={new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10)} />
                        <input name="reason" required maxLength={200} placeholder="Back early because…" aria-label="Reason" className={`${inputCls} w-[180px]`} />
                        <Submit className={btnQuiet} pending="Saving">I am back today</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        ) : <Empty pic="calendar">No leave asked for yet</Empty>}
      </Section>
    </div>
  );
}
