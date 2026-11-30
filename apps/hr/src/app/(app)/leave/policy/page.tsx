import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { Tables } from "@/lib/database.types";
import { todayIST, fmtDays, EMPLOYMENT_TYPES } from "@/lib/format";
import { ACCRUAL_LABEL, APPLIES_LABEL, MONTHS, leaveStartMonth, leaveYearOf } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { TimeTabs, LEAVE_TABS } from "@/components/time-nav";
import { ActionForm, Submit } from "@/components/action-form";
import { toggleLeaveType, seedLeaveTypes, allocateYear } from "../../actions";
import { saveLeaveType, runAccrual, closeLeaveYear, encashLeave, saveEscalation, expireCompOff } from "../../time-actions";

export const metadata = { title: "Leave policy" };

// The 0286 columns are not in the generated types yet.
type LeaveTypeRow = Tables<{ schema: "hr" }, "leave_type"> & { comp_off_expiry_days: number | null; prorate_joiners: boolean };

export default async function LeavePolicy({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { db, org } = await requireAdmin();
  const q = await searchParams;
  const [typesQ, peopleQ, approvalQ, settingsQ] = await Promise.all([
    loose(db).from("leave_type").select("*").eq("org_id", org.id).order("name"),
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).neq("status", "left").order("full_name").limit(1000),
    db.from("approval_setting").select("escalate_after_days").eq("org_id", org.id).maybeSingle(),
    db.from("settings").select("leave_year, fy_start_month").eq("org_id", org.id).maybeSingle(),
  ]);
  // A new leave type starts its year when the organisation's leave year does.
  const defaultStart = leaveStartMonth(settingsQ.data);
  // The leave year now, named by the calendar year it started in (a financial year that began in April 2026 is 2026 until March 2027).
  const year = leaveYearOf(todayIST(), defaultStart);
  const types = (typesQ.data ?? []) as LeaveTypeRow[];
  const editing = types.find((t) => String(t.id) === q.type);
  const encashable = types.filter((t) => t.encashable && t.active);
  const escalate = approvalQ.data?.escalate_after_days ?? 3;

  const rules = (t: (typeof types)[number]) => [
    t.accrual !== "yearly" && (t.accrual === "monthly" ? "Earned monthly" : `Earned: ${t.accrual_days} for every ${t.accrual_per_days} days worked`),
    t.cycle_start_month !== 1 && `Year starts in ${MONTHS[t.cycle_start_month - 1]}`,
    t.carry_forward && `Carries forward${t.carry_forward_cap != null ? ` up to ${t.carry_forward_cap}` : ""}`,
    t.encashable && "Can be encashed",
    t.sandwich_rule && "Sandwich rule",
    t.is_comp_off && (t.comp_off_expiry_days ? `Comp-off lapses after ${t.comp_off_expiry_days} days` : "Comp-off does not lapse"),
    t.annual_quota > 0 && t.accrual === "yearly" && !t.prorate_joiners && "Joiners get the full year",
    !t.half_day_allowed && "No half days",
    t.is_comp_off && "Comp-off",
    t.applies_to !== "all" && APPLIES_LABEL[t.applies_to],
    t.only_gender && `${t.only_gender === "female" ? "Women" : "Men"} only`,
    t.only_employment?.length && `For ${t.only_employment.join(", ")}`,
  ].filter(Boolean).join(". ");

  return (
    <div>
      <PageHeader title="Leave policy" sub="Leave types, how the days are earned, and the year end" />
      <TimeTabs items={LEAVE_TABS} current="/leave/policy" />

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Section title="Leave types" flush>
          {types.length ? (
            <Table head={[{ label: "Type" }, { label: "Per year", right: true }, { label: "Status" }, { label: "" }]}>
              {types.map((t) => (
                <tr key={t.id}>
                  <td className={td}>
                    <span className="font-medium text-cx-text">{t.name}</span> <span className="text-cx-faint">{t.code}</span>
                    <div className="max-w-[52ch] text-[12.5px] text-cx-muted">{!t.is_paid ? "Unpaid (loss of pay). " : ""}{rules(t)}</div>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{t.is_paid ? fmtDays(Number(t.annual_quota)) : ""}</td>
                  <td className={td}><Status tone={t.active ? "ok" : "off"}>{t.active ? "In use" : "Off"}</Status></td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <a href={`/leave/policy?type=${t.id}#type-form`} className="mr-3 text-cx-link hover:underline">Edit</a>
                    <span className="inline-block align-middle">
                      <ActionForm action={toggleLeaveType}>
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="active" value={t.active ? "0" : "1"} />
                        <Submit className={btnGhost}>{t.active ? "Turn off" : "Turn on"}</Submit>
                      </ActionForm>
                    </span>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="px-5 py-8 text-center">
              <Empty>No leave types yet.</Empty>
              <ActionForm action={seedLeaveTypes}>
                <Submit className={btnPrimary} pending="Adding">Add casual, sick, earned and unpaid leave</Submit>
              </ActionForm>
            </div>
          )}
        </Section>

        <div id="type-form">
          <Section title={editing ? `Edit ${editing.name}` : "Add a leave type"}>
            <ActionForm action={saveLeaveType} reset={!editing} className="space-y-3" key={editing?.id ?? "new"}>
              {editing && <input type="hidden" name="id" value={editing.id} />}
              <div className="grid grid-cols-[90px_minmax(0,1fr)] gap-3">
                <div><label htmlFor="code" className={labelCls}>Code</label><input id="code" name="code" required maxLength={10} placeholder="ML" defaultValue={editing?.code ?? ""} className={`${inputCls} uppercase`} /></div>
                <div><label htmlFor="name" className={labelCls}>Name</label><input id="name" name="name" required maxLength={80} placeholder="Maternity leave" defaultValue={editing?.name ?? ""} className={inputCls} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="annual_quota" className={labelCls}>Days per year</label><input id="annual_quota" name="annual_quota" type="number" min={0} max={366} step="0.25" defaultValue={editing ? Number(editing.annual_quota) : 0} className={inputCls} /></div>
                <div>
                  <label htmlFor="cycle_start_month" className={labelCls}>Leave year starts in</label>
                  <select id="cycle_start_month" name="cycle_start_month" defaultValue={editing?.cycle_start_month ?? defaultStart} className={inputCls}>
                    {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}{i === 0 ? " (calendar year)" : i === 3 ? " (financial year)" : ""}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="accrual" className={labelCls}>How the days are given</label>
                <select id="accrual" name="accrual" defaultValue={editing?.accrual ?? "yearly"} className={inputCls}>
                  {Object.entries(ACCRUAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label htmlFor="accrual_days" className={labelCls}>For days worked: days earned</label><input id="accrual_days" name="accrual_days" type="number" min={0.25} step="0.25" defaultValue={editing?.accrual_days ?? ""} placeholder="1" className={inputCls} /></div>
                <div><label htmlFor="accrual_per_days" className={labelCls}>for every (days worked)</label><input id="accrual_per_days" name="accrual_per_days" type="number" min={1} defaultValue={editing?.accrual_per_days ?? ""} placeholder="20" className={inputCls} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="applies_to" className={labelCls}>Applies to</label>
                  <select id="applies_to" name="applies_to" defaultValue={editing?.applies_to ?? "all"} className={inputCls}>
                    {Object.entries(APPLIES_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="only_gender" className={labelCls}>Limited to</label>
                  <select id="only_gender" name="only_gender" defaultValue={editing?.only_gender ?? ""} className={inputCls}>
                    <option value="">Everyone</option><option value="female">Women</option><option value="male">Men</option>
                  </select>
                </div>
              </div>
              <fieldset>
                <legend className={labelCls}>Employment types (none ticked = all)</legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {EMPLOYMENT_TYPES.map(([k, v]) => (
                    <label key={k} className="flex items-center gap-1.5 text-[13px] text-cx-text-2">
                      <input type="checkbox" name="only_employment" value={k} defaultChecked={editing?.only_employment?.includes(k) ?? false} className="h-4 w-4 accent-cx-text" /> {v}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="space-y-1.5 text-[13.5px] text-cx-text-2">
                <label className="flex items-center gap-2"><input type="checkbox" name="is_paid" defaultChecked={editing ? editing.is_paid : true} className="h-4 w-4 accent-cx-text" /> Paid leave (uses a balance). Unticked = loss of pay.</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="half_day_allowed" defaultChecked={editing ? editing.half_day_allowed : true} className="h-4 w-4 accent-cx-text" /> Half days allowed</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="sandwich_rule" defaultChecked={editing?.sandwich_rule ?? false} className="h-4 w-4 accent-cx-text" /> Sandwich rule: holidays and week-offs between leave days count as leave</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="carry_forward" defaultChecked={editing?.carry_forward ?? false} className="h-4 w-4 accent-cx-text" /> Unused days carry forward at year end</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="encashable" defaultChecked={editing?.encashable ?? false} className="h-4 w-4 accent-cx-text" /> Can be encashed</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="allow_negative" defaultChecked={editing?.allow_negative ?? false} className="h-4 w-4 accent-cx-text" /> Can go below zero</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="prorate_joiners" defaultChecked={editing ? editing.prorate_joiners : true} className="h-4 w-4 accent-cx-text" /> Joiners get a share of the year (pro-rated by days from the joining date)</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="is_comp_off" defaultChecked={editing?.is_comp_off ?? false} className="h-4 w-4 accent-cx-text" /> This is the comp-off type (earned by working on holidays)</label>
              </div>
              <div><label htmlFor="comp_off_expiry_days" className={labelCls}>Comp-off lapses after (days from the day worked, empty = never)</label><input id="comp_off_expiry_days" name="comp_off_expiry_days" type="number" min={1} max={730} defaultValue={editing?.comp_off_expiry_days ?? ""} placeholder="90" className={inputCls} /></div>
              <div><label htmlFor="carry_forward_cap" className={labelCls}>Carry forward at most (days, empty = no limit)</label><input id="carry_forward_cap" name="carry_forward_cap" type="number" min={0} step="0.5" defaultValue={editing?.carry_forward_cap ?? ""} className={inputCls} /></div>
              <div className="flex gap-2">
                <Submit className={btnPrimary} pending="Saving">{editing ? "Save leave type" : "Add leave type"}</Submit>
                {editing && <a href="/leave/policy" className={btnGhost}>Cancel</a>}
              </div>
            </ActionForm>
          </Section>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Section title="Giving the days">
          <p className="mb-3 text-[13.5px] text-cx-text-2">Yearly types: gives every current employee the days of each paid type, once. People who joined during the year get a share of it. Safe to run again after new people join.</p>
          <ActionForm action={allocateYear} className="mb-4 flex items-center gap-2">
            <label htmlFor="year" className="sr-only">Year</label>
            <select id="year" name="year" defaultValue={year} className={`${inputBase} w-auto`}>
              <option value={year - 1}>{year - 1}</option><option value={year}>{year}</option><option value={year + 1}>{year + 1}</option>
            </select>
            <Submit className={btnPrimary} pending="Allocating">Allocate yearly leave</Submit>
          </ActionForm>
          <p className="mb-3 text-[13.5px] text-cx-text-2">Monthly and days-worked types: credits what has been earned up to today and not yet given.</p>
          <ActionForm action={runAccrual}><Submit className={btnGhost} pending="Crediting">Credit earned leave</Submit></ActionForm>
          <p className="mb-3 mt-4 text-[13.5px] text-cx-text-2">Comp-off that has passed its last day comes off the balance each night, unused days only (oldest used first). To do it now:</p>
          <ActionForm action={expireCompOff}><Submit className={btnGhost} pending="Working it out">Expire comp-off now</Submit></ActionForm>
        </Section>

        <Section title="Year end">
          <p className="mb-3 text-[13.5px] text-cx-text-2">Once a leave year is over, unused days lapse, or carry forward up to each type&apos;s limit. Choose the year it started in. Running it again changes nothing.</p>
          <ActionForm action={closeLeaveYear} className="flex items-center gap-2">
            <label htmlFor="cy" className="sr-only">Year</label>
            <select id="cy" name="year" defaultValue={year - 1} className={`${inputBase} w-auto`}>
              <option value={year - 2}>{year - 2}</option><option value={year - 1}>{year - 1}</option><option value={year}>{year}</option>
            </select>
            <Submit className={btnPrimary} pending="Closing">Close the year</Submit>
          </ActionForm>
          <hr className="my-4 border-cx-line" />
          <h3 className="mb-1 text-[14px] font-semibold text-cx-text">Approvals that wait too long</h3>
          <p className="mb-3 text-[13.5px] text-cx-text-2">After this many days, the approver&apos;s own approver can decide too. 0 turns it off.</p>
          <ActionForm action={saveEscalation} className="flex items-center gap-2">
            <label htmlFor="esc" className="sr-only">Days</label>
            <input id="esc" name="days" type="number" min={0} max={30} defaultValue={escalate} className={`${inputBase} w-20`} />
            <Submit className={btnGhost} pending="Saving">Save</Submit>
          </ActionForm>
        </Section>

        <Section title="Encash leave">
          {encashable.length ? (
            <ActionForm action={encashLeave} reset className="space-y-3">
              <div>
                <label htmlFor="en-emp" className={labelCls}>Employee</label>
                <select id="en-emp" name="employee_id" required className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {(peopleQ.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.code})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="en-type" className={labelCls}>Leave</label>
                  <select id="en-type" name="leave_type_id" required className={inputCls} defaultValue={encashable[0].id}>
                    {encashable.map((t) => <option key={t.id} value={t.id}>{t.code}</option>)}
                  </select>
                </div>
                <div><label htmlFor="en-year" className={labelCls}>Year</label><input id="en-year" name="year" type="number" defaultValue={year} className={inputCls} /></div>
                <div><label htmlFor="en-days" className={labelCls}>Days</label><input id="en-days" name="days" type="number" min={0.5} step="0.5" required className={inputCls} /></div>
              </div>
              <div><label htmlFor="en-note" className={labelCls}>Note</label><input id="en-note" name="note" maxLength={300} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Encash</Submit>
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-muted">Tick “Can be encashed” on a leave type to pay out its unused days. Payroll picks up what you record here.</p>}
        </Section>
      </div>
    </div>
  );
}
