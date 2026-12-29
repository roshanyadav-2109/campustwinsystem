import { requireAdmin } from "@/lib/context";
import { loose } from "@/lib/loose";
import type { Tables } from "@/lib/database.types";
import { todayIST, fmtDays, EMPLOYMENT_TYPES } from "@/lib/format";
import { ACCRUAL_LABEL, APPLIES_LABEL, MONTHS, leaveStartMonth, leaveYearOf } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { RequireWhen } from "@/components/require-when";
import { toggleLeaveType, seedLeaveTypes, allocateYear } from "../../actions";
import { saveLeaveType, runAccrual, closeLeaveYear, encashLeave, saveEscalation, expireCompOff } from "../../time-actions";

export const metadata = { title: "Leave types" };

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
    t.encashable && "Can be paid out",
    t.sandwich_rule && "Sandwich rule",
    t.is_comp_off && (t.comp_off_expiry_days ? `Use comp-off within ${t.comp_off_expiry_days} days` : "Comp-off never ends"),
    t.annual_quota > 0 && t.accrual === "yearly" && !t.prorate_joiners && "New joiners get the full year",
    !t.half_day_allowed && "No half days",
    t.is_comp_off && "Comp-off",
    t.applies_to !== "all" && APPLIES_LABEL[t.applies_to],
    t.only_gender && `${t.only_gender === "female" ? "Women" : "Men"} only`,
    t.only_employment?.length && `For ${t.only_employment.join(", ")}`,
  ].filter(Boolean).join(". ");

  return (
    <div>
      <PageHeader title="Leave types" />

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
              <Empty>No leave types yet. Start with the usual ones.</Empty>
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
                  <select required id="cycle_start_month" name="cycle_start_month" defaultValue={editing?.cycle_start_month ?? defaultStart} className={inputCls}>
                    {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}{i === 0 ? " (calendar year)" : i === 3 ? " (financial year)" : ""}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="accrual" className={labelCls}>When the days are given</label>
                <select required id="accrual" name="accrual" defaultValue={editing?.accrual ?? "yearly"} className={inputCls}>
                  {Object.entries(ACCRUAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <RequireWhen field="accrual" values={["per_days_worked"]}><label htmlFor="accrual_days" className={labelCls}>For days worked: days earned</label><input id="accrual_days" name="accrual_days" data-req type="number" min={0.25} step="0.25" defaultValue={editing?.accrual_days ?? ""} placeholder="1" className={inputCls} /></RequireWhen>
                <RequireWhen field="accrual" values={["per_days_worked"]}><label htmlFor="accrual_per_days" className={labelCls}>for every (days worked)</label><input id="accrual_per_days" name="accrual_per_days" data-req type="number" min={1} defaultValue={editing?.accrual_per_days ?? ""} placeholder="20" className={inputCls} /></RequireWhen>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="applies_to" className={labelCls}>Applies to</label>
                  <select required id="applies_to" name="applies_to" defaultValue={editing?.applies_to ?? "all"} className={inputCls}>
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
                <legend className={labelCls}>Only for these kinds of staff (none ticked = all)</legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {EMPLOYMENT_TYPES.map(([k, v]) => (
                    <label key={k} className="flex items-center gap-1.5 text-[13px] text-cx-text-2">
                      <input type="checkbox" name="only_employment" value={k} defaultChecked={editing?.only_employment?.includes(k) ?? false} className="h-4 w-4 accent-cx-text" /> {v}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="space-y-1.5 text-[13.5px] text-cx-text-2">
                <label className="flex items-center gap-2"><input type="checkbox" name="is_paid" defaultChecked={editing ? editing.is_paid : true} className="h-4 w-4 accent-cx-text" /> Paid leave (without this, it is unpaid days)</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="half_day_allowed" defaultChecked={editing ? editing.half_day_allowed : true} className="h-4 w-4 accent-cx-text" /> Half days allowed</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="sandwich_rule" defaultChecked={editing?.sandwich_rule ?? false} className="h-4 w-4 accent-cx-text" /> Holidays and week-offs between leave days also count as leave (sandwich rule)</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="carry_forward" defaultChecked={editing?.carry_forward ?? false} className="h-4 w-4 accent-cx-text" /> Unused days carry forward at year end</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="encashable" defaultChecked={editing?.encashable ?? false} className="h-4 w-4 accent-cx-text" /> Can be paid out</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="allow_negative" defaultChecked={editing?.allow_negative ?? false} className="h-4 w-4 accent-cx-text" /> Balance can go below zero</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="prorate_joiners" defaultChecked={editing ? editing.prorate_joiners : true} className="h-4 w-4 accent-cx-text" /> People who join mid-year get a share</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="is_comp_off" defaultChecked={editing?.is_comp_off ?? false} className="h-4 w-4 accent-cx-text" /> This is day off for extra work (earned by working on a holiday)</label>
              </div>
              <div><label htmlFor="comp_off_expiry_days" className={labelCls}>Comp-off must be used within (days, empty = no limit)</label><input id="comp_off_expiry_days" name="comp_off_expiry_days" type="number" min={1} max={730} defaultValue={editing?.comp_off_expiry_days ?? ""} placeholder="90" className={inputCls} /></div>
              <div><label htmlFor="carry_forward_cap" className={labelCls}>Most days carried forward (empty = no limit)</label><input id="carry_forward_cap" name="carry_forward_cap" type="number" min={0} step="0.5" defaultValue={editing?.carry_forward_cap ?? ""} className={inputCls} /></div>
              <div className="flex gap-2">
                <Submit className={btnPrimary} pending="Saving">{editing ? "Save leave type" : "Add leave type"}</Submit>
                {editing && <a href="/leave/policy" className={btnGhost}>Cancel</a>}
              </div>
            </ActionForm>
          </Section>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Section title="Give leave for the year">
          <p className="mb-3 text-[13.5px] text-cx-text-2">Everyone gets their days once. Pressing it again adds nothing twice.</p>
          <ActionForm action={allocateYear} className="mb-4 flex items-center gap-2">
            <label htmlFor="year" className="sr-only">Year</label>
            <select required id="year" name="year" defaultValue={year} className={`${inputBase} w-auto`}>
              <option value={year - 1}>{year - 1}</option><option value={year}>{year}</option><option value={year + 1}>{year + 1}</option>
            </select>
            <Submit className={btnPrimary} pending="Giving">Give leave</Submit>
          </ActionForm>
          <p className="mb-3 text-[13.5px] text-cx-text-2">For leave earned monthly or by days worked.</p>
          <ActionForm action={runAccrual}><Submit className={btnGhost} pending="Adding">Add earned leave</Submit></ActionForm>
          <p className="mb-3 mt-4 text-[13.5px] text-cx-text-2">Old day off for extra work is taken off every night. To do it now:</p>
          <ActionForm action={expireCompOff}><Submit className={btnGhost} pending="Working it out">Remove old extra-work days</Submit></ActionForm>
        </Section>

        <Section title="Year end">
          <p className="mb-3 text-[13.5px] text-cx-text-2">Unused days carry forward up to the limit of each type, and the rest end. Choose the year it started in.</p>
          <ActionForm action={closeLeaveYear} className="flex items-center gap-2">
            <label htmlFor="cy" className="sr-only">Year</label>
            <select required id="cy" name="year" defaultValue={year - 1} className={`${inputBase} w-auto`}>
              <option value={year - 2}>{year - 2}</option><option value={year - 1}>{year - 1}</option><option value={year}>{year}</option>
            </select>
            <Submit className={btnPrimary} pending="Closing">Close the year</Submit>
          </ActionForm>
          <hr className="my-4 border-cx-line" />
          <h3 className="mb-1 text-[14px] font-semibold text-cx-text">When an approver does not answer</h3>
          <p className="mb-3 text-[13.5px] text-cx-text-2">After this many days, the next senior can also approve. 0 turns it off.</p>
          <ActionForm action={saveEscalation} className="flex items-center gap-2">
            <label htmlFor="esc" className="sr-only">Days</label>
            <input id="esc" name="days" type="number" min={0} max={30} defaultValue={escalate} className={`${inputBase} w-20`} />
            <Submit className={btnGhost} pending="Saving">Save</Submit>
          </ActionForm>
        </Section>

        <Section title="Pay for unused leave">
          {encashable.length ? (
            <ActionForm action={encashLeave} reset className="space-y-3">
              <div>
                <label htmlFor="en-emp" className={labelCls}>Staff member</label>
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
                <div><label htmlFor="en-year" className={labelCls}>Year</label><input required id="en-year" name="year" type="number" defaultValue={year} className={inputCls} /></div>
                <div><label htmlFor="en-days" className={labelCls}>Days</label><input id="en-days" name="days" type="number" min={0.5} step="0.5" required className={inputCls} /></div>
              </div>
              <div><label htmlFor="en-note" className={labelCls}>Note</label><input id="en-note" name="note" maxLength={300} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Pay with salary</Submit>
            </ActionForm>
          ) : <p className="text-[13.5px] text-cx-muted">Tick “Can be paid out” on a leave type first.</p>}
        </Section>
      </div>
    </div>
  );
}
