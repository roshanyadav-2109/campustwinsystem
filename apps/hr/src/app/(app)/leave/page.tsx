import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { todayIST, fmtDate, fmtDays, LEAVE_STATUS_LABEL } from "@/lib/format";
import { fmtN } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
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
  const hasComp = (types.data ?? []).some((t) => t.is_comp_off);
  const awayList = away.data ?? [];
  // The type asked for last time comes up first (most people take the same kind of leave again).
  const lastType = (requests.data ?? []).map((r) => r.leave_type_id).find((id) => usable.some((t) => t.id === id));

  return (
    <div>
      <PageHeader title="My leave" sub={`Balances as on ${fmtDate(today)}`}>
        <Link href="/leave/team" className={btnGhost}>Team calendar</Link>
      </PageHeader>

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Section title="Balance" flush>
            {bal.length ? (
              <Table head={[{ label: "Leave type" }, { label: "This year", right: true }, { label: "Used", right: true }, { label: "Left", right: true }]}>
                {bal.map((b) => (
                  <tr key={b.leave_type_id}>
                    <td className={td}><span className="font-medium text-cx-text">{b.name}</span> <span className="text-cx-faint">{b.code}</span>{!b.is_paid && <div className="text-[12.5px] text-cx-muted">Unpaid, no balance needed</div>}</td>
                    <td className={`${td} text-right tabular-nums`}>{b.is_paid ? fmtN(b.credited) : ""}</td>
                    <td className={`${td} text-right tabular-nums`}>{fmtN(b.used)}</td>
                    <td className={`${td} text-right tabular-nums font-medium text-cx-text`}>{b.is_paid ? fmtDays(Number(b.remaining)) : ""}</td>
                  </tr>
                ))}
              </Table>
            ) : <Empty>Your organisation has not set up leave types for you yet.</Empty>}
          </Section>

          {hasComp && (
            <Section title="Comp-off" desc="Worked on a holiday or week-off? Ask for the day back as leave." flush>
              <div className="p-5">
                <ActionForm action={requestCompOff} reset className="grid gap-3 sm:grid-cols-[150px_110px_minmax(0,1fr)_auto] sm:items-end">
                  <div><label htmlFor="co-day" className={labelCls}>Day worked</label><input id="co-day" name="day" type="date" required max={today} className={inputCls} /></div>
                  <div>
                    <label htmlFor="co-days" className={labelCls}>Days</label>
                    <select id="co-days" name="days" className={inputCls} defaultValue="1"><option value="1">1 day</option><option value="0.5">Half a day</option></select>
                  </div>
                  <div><label htmlFor="co-why" className={labelCls}>What you did</label><input id="co-why" name="reason" required maxLength={300} className={inputCls} /></div>
                  <Submit className={btnPrimary} pending="Sending">Ask</Submit>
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
        </div>

        <div className="space-y-4">
          <Section title="Apply for leave">
            <ActionForm action={applyLeave} reset className="space-y-3">
              <div>
                <label htmlFor="leave_type_id" className={labelCls}>Leave type</label>
                <select id="leave_type_id" name="leave_type_id" required className={inputCls} defaultValue={lastType ?? ""}>
                  <option value="" disabled>Choose</option>
                  {usable.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="from_date" className={labelCls}>First day</label>
                  <input id="from_date" name="from_date" type="date" required className={inputCls} min={`${Number(today.slice(0, 4)) - 1}-01-01`} />
                </div>
                <div>
                  <label htmlFor="to_date" className={labelCls}>Last day <span className="font-normal text-cx-faint">(empty: one day)</span></label>
                  <input id="to_date" name="to_date" type="date" className={inputCls} min={`${Number(today.slice(0, 4)) - 1}-01-01`} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2">
                <input type="checkbox" name="half_day" className="h-4 w-4 accent-cx-text" /> Half day (one date only)
              </label>
              <div>
                <label htmlFor="reason" className={labelCls}>Reason</label>
                <textarea id="reason" name="reason" required maxLength={500} rows={2} className={inputCls} />
              </div>
              <p className="text-[12.5px] text-cx-muted">Holidays and week-offs in between are not counted, unless the leave type counts them (the sandwich rule).</p>
              <Submit className={btnPrimary} pending="Sending">Send for approval</Submit>
            </ActionForm>
          </Section>

          <Section title="Away today" desc={awayList.length ? undefined : "Nobody is on approved leave today."} flush={awayList.length > 0}>
            {awayList.length > 0 && (
              <ul className="divide-y divide-cx-line">
                {awayList.slice(0, 12).map((a) => (
                  <li key={a.employee_id} className="px-5 py-2 text-[13.5px]">
                    <span className="text-cx-text">{a.full_name}</span> <span className="text-cx-muted">{a.leave_type}{Number(a.fraction) < 1 ? ", half day" : ""}, back after {fmtDate(a.until)}</span>
                  </li>
                ))}
                {awayList.length > 12 && <li className="px-5 py-2 text-[12.5px] text-cx-muted">and {awayList.length - 12} more</li>}
              </ul>
            )}
          </Section>
        </div>
      </div>

      <Section title="My requests" flush>
        {requests.data?.length ? (
          <Table head={[{ label: "Dates" }, { label: "Type" }, { label: "Days", right: true }, { label: "Status" }, { label: "" }]}>
            {requests.data.map((r) => {
              const canCancel = r.status === "pending" || (r.status === "approved" && r.from_date > today);
              return (
                <tr key={r.id}>
                  <td className={td}>
                    <span className="text-cx-text">{fmtDate(r.from_date)}{r.to_date !== r.from_date && ` to ${fmtDate(r.to_date)}`}</span>
                    <div className="text-[12.5px] text-cx-muted">{r.reason}</div>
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
        ) : <Empty>No leave requests yet.</Empty>}
      </Section>
    </div>
  );
}
