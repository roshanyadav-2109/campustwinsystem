import { requireAdmin } from "@/lib/context";
import { todayIST, fmtDate } from "@/lib/format";
import { WEEKDAYS, fmtClock, fmtN } from "@/lib/time";
import { PageHeader, Section, Empty, Table, td, inputCls, inputBase, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { TimeTabs, ATTENDANCE_TABS } from "@/components/time-nav";
import { ActionForm, Submit } from "@/components/action-form";
import { saveShift, assignShift, setRoster, saveEmployeeWork } from "../../time-actions";

export const metadata = { title: "Shifts and rosters" };

type Search = { shift?: string; person?: string };

export default async function Shifts({ searchParams }: { searchParams: Promise<Search> }) {
  const { db, org } = await requireAdmin();
  const q = await searchParams;
  const today = todayIST();

  const [shifts, people, assigns, work, cals] = await Promise.all([
    db.from("shift").select("*").eq("org_id", org.id).order("name"),
    db.from("employee").select("id, code, full_name").eq("org_id", org.id).neq("status", "left").order("full_name").limit(1000),
    db.from("shift_assignment").select("employee_id, shift_id, from_date").eq("org_id", org.id).lte("from_date", today).order("from_date", { ascending: false }).limit(5000),
    db.from("employee_work").select("*").eq("org_id", org.id),
    db.from("holiday_calendar").select("id, name, is_default").eq("org_id", org.id).order("name"),
  ]);
  const list = shifts.data ?? [];
  const staff = people.data ?? [];
  const editing = list.find((s) => String(s.id) === q.shift);
  const now = new Map<number, number>();
  for (const a of assigns.data ?? []) if (!now.has(a.employee_id)) now.set(a.employee_id, a.shift_id);
  const shiftName = new Map(list.map((s) => [s.id, s.name]));
  const defaultShift = list.find((s) => s.is_default && s.active);
  const workBy = new Map((work.data ?? []).map((w) => [w.employee_id, w]));
  const calName = new Map((cals.data ?? []).map((c) => [c.id, c.name]));
  const person = staff.find((p) => String(p.id) === q.person);
  const pw = person ? workBy.get(person.id) : undefined;
  const active = list.filter((s) => s.active);

  const peoplePick = (name: string) => (
    <fieldset>
      <legend className={labelCls}>People</legend>
      <div className="max-h-48 overflow-y-auto rounded-md border border-cx-line-strong bg-cx-card p-2">
        {staff.length ? staff.map((p) => (
          <label key={p.id} className="flex items-center gap-2 px-1 py-0.5 text-[13.5px] text-cx-text-2">
            <input type="checkbox" name={name} value={p.id} className="h-4 w-4 accent-cx-text" /> {p.full_name} <span className="text-cx-faint">{p.code}</span>
          </label>
        )) : <p className="p-2 text-[13px] text-cx-muted">No employees yet.</p>}
      </div>
    </fieldset>
  );

  return (
    <div>
      <PageHeader title="Shifts and rosters" sub="Working hours, week-offs, and who works when" />
      <TimeTabs items={ATTENDANCE_TABS} current="/attendance/shifts" />

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Section title="Shifts" desc="With no shift, every Sunday is a week-off and nobody is marked late." flush>
          {list.length ? (
            <Table head={[{ label: "Shift" }, { label: "Hours" }, { label: "Full day / half day", right: true }, { label: "Week-offs" }, { label: "" }]}>
              {list.map((s) => (
                <tr key={s.id}>
                  <td className={td}>
                    <span className="font-medium text-cx-text">{s.name}</span>
                    <div className="text-[12.5px] text-cx-muted">{s.is_default && "Default. "}{!s.active && "Off"}</div>
                  </td>
                  <td className={`${td} tabular-nums`}>{fmtClock(s.start_time)} to {fmtClock(s.end_time)}<div className="text-[12.5px] text-cx-muted">{s.grace_minutes} min grace{s.end_time <= s.start_time ? ", overnight (ends the next morning)" : ""}</div></td>
                  <td className={`${td} text-right tabular-nums`}>{fmtN(s.full_day_minutes / 60)} h / {fmtN(s.half_day_minutes / 60)} h</td>
                  <td className={td}>{(s.week_offs ?? []).map((d: number) => WEEKDAYS[d].slice(0, 3)).join(", ") || "None"}</td>
                  <td className={`${td} text-right`}><a href={`/attendance/shifts?shift=${s.id}`} className="text-cx-link hover:underline">Edit</a></td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No shifts yet. Add a general shift to start marking late arrivals.</Empty>}
        </Section>

        <Section title={editing ? `Edit ${editing.name}` : "Add a shift"}>
          <ActionForm action={saveShift} reset={!editing} className="space-y-3" key={editing?.id ?? "new"}>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div><label htmlFor="sh-name" className={labelCls}>Name</label><input id="sh-name" name="name" required maxLength={60} defaultValue={editing?.name ?? ""} placeholder="General" className={inputCls} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label htmlFor="sh-start" className={labelCls}>Starts</label><input id="sh-start" name="start_time" type="time" required defaultValue={editing?.start_time?.slice(0, 5) ?? "09:00"} className={inputCls} /></div>
              <div><label htmlFor="sh-end" className={labelCls}>Ends</label><input id="sh-end" name="end_time" type="time" required defaultValue={editing?.end_time?.slice(0, 5) ?? "18:00"} className={inputCls} /></div>
            </div>
            <p className="-mt-1 text-[12.5px] text-cx-muted">A night shift ends the next morning (for example 22:00 to 06:00): enter an end time earlier than the start. Punches after midnight count to the day the shift started.</p>
            <div className="grid grid-cols-3 gap-3">
              <div><label htmlFor="sh-grace" className={labelCls}>Grace (min)</label><input id="sh-grace" name="grace_minutes" type="number" min={0} max={120} defaultValue={editing?.grace_minutes ?? 10} className={inputCls} /></div>
              <div><label htmlFor="sh-full" className={labelCls}>Full day (h)</label><input id="sh-full" name="full_hours" type="number" min={1} max={24} step="0.5" defaultValue={editing ? editing.full_day_minutes / 60 : 8} className={inputCls} /></div>
              <div><label htmlFor="sh-half" className={labelCls}>Half day (h)</label><input id="sh-half" name="half_hours" type="number" min={0.5} max={24} step="0.5" defaultValue={editing ? editing.half_day_minutes / 60 : 4} className={inputCls} /></div>
            </div>
            <p className="-mt-1 text-[12.5px] text-cx-muted">Worked less than the half-day hours counts as absent; less than the full-day hours counts as a half day.</p>
            <fieldset>
              <legend className={labelCls}>Week-offs</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {WEEKDAYS.map((d, i) => (
                  <label key={d} className="flex items-center gap-1.5 text-[13.5px] text-cx-text-2">
                    <input type="checkbox" name="week_off" value={i} defaultChecked={editing ? (editing.week_offs ?? []).includes(i) : i === 0} className="h-4 w-4 accent-cx-text" /> {d.slice(0, 3)}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="is_default" defaultChecked={editing ? editing.is_default : !defaultShift} className="h-4 w-4 accent-cx-text" /> Default shift (for people with none assigned)</label>
            {editing && (
              <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2"><input type="checkbox" name="active" value="1" defaultChecked={editing.active} className="h-4 w-4 accent-cx-text" /> In use</label>
            )}
            <div className="flex gap-2">
              <Submit className={btnPrimary} pending="Saving">{editing ? "Save shift" : "Add shift"}</Submit>
              {editing && <a href="/attendance/shifts" className={btnGhost}>Cancel</a>}
            </div>
          </ActionForm>
        </Section>
      </div>

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
        <Section title="Give a shift" desc="Applies from the date chosen, until the next shift given.">
          <ActionForm action={assignShift} reset className="space-y-3">
            {peoplePick("employee")}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="as-shift" className={labelCls}>Shift</label>
                <select id="as-shift" name="shift_id" required className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div><label htmlFor="as-from" className={labelCls}>From</label><input id="as-from" name="from_date" type="date" required defaultValue={today} className={inputCls} /></div>
            </div>
            <Submit className={btnPrimary} pending="Saving">Give shift</Submit>
          </ActionForm>
        </Section>

        <Section title="Roster for rotating shifts" desc="Day-by-day entries beat the standing shift. Choose a day off for a week-off.">
          <ActionForm action={setRoster} reset className="space-y-3">
            {peoplePick("employee")}
            <div className="grid grid-cols-3 gap-3">
              <div><label htmlFor="ro-from" className={labelCls}>From</label><input id="ro-from" name="from_date" type="date" required defaultValue={today} className={inputCls} /></div>
              <div><label htmlFor="ro-to" className={labelCls}>To</label><input id="ro-to" name="to_date" type="date" required defaultValue={today} className={inputCls} /></div>
              <div>
                <label htmlFor="ro-shift" className={labelCls}>Works</label>
                <select id="ro-shift" name="shift_id" required className={inputCls} defaultValue="">
                  <option value="" disabled>Choose</option>
                  {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  <option value="off">Day off</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Submit className={btnPrimary} pending="Saving">Save roster</Submit>
              <button name="mode" value="clear" formNoValidate className={btnGhost}>Clear these days</button>
            </div>
          </ActionForm>
        </Section>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section title="People" desc="Shift in force today, holiday calendar, approver and device code." flush>
          {staff.length ? (
            <Table head={[{ label: "Employee" }, { label: "Shift today" }, { label: "Calendar" }, { label: "Device code" }, { label: "" }]}>
              {staff.map((p) => {
                const w = workBy.get(p.id);
                const sid = now.get(p.id);
                return (
                  <tr key={p.id}>
                    <td className={td}><span className="font-medium text-cx-text">{p.full_name}</span> <span className="text-cx-faint">{p.code}</span>{w?.vacation_staff && <div className="text-[12.5px] text-cx-muted">Vacation staff</div>}</td>
                    <td className={td}>{sid ? shiftName.get(sid) : defaultShift ? <span className="text-cx-muted">{defaultShift.name} (default)</span> : <span className="text-cx-muted">None</span>}</td>
                    <td className={td}>{w?.holiday_calendar_id ? calName.get(w.holiday_calendar_id) : <span className="text-cx-muted">By location</span>}</td>
                    <td className={td}>{w?.device_code ?? <span className="text-cx-muted">Employee number</span>}</td>
                    <td className={`${td} text-right`}><a href={`/attendance/shifts?person=${p.id}#person`} className="text-cx-link hover:underline">Edit</a></td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No employees yet.</Empty>}
        </Section>

        <div id="person">
          <Section title={person ? person.full_name : "Person settings"}>
            {person ? (
              <ActionForm action={saveEmployeeWork} className="space-y-3" key={person.id}>
                <input type="hidden" name="employee_id" value={person.id} />
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text-2">
                  <input type="checkbox" name="vacation_staff" defaultChecked={pw?.vacation_staff ?? false} className="h-4 w-4 accent-cx-text" /> Vacation staff (teachers on the academic calendar)
                </label>
                <div>
                  <label htmlFor="pw-cal" className={labelCls}>Holiday calendar</label>
                  <select id="pw-cal" name="calendar_id" className={inputCls} defaultValue={pw?.holiday_calendar_id ?? ""}>
                    <option value="">By location, else the default</option>
                    {(cals.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="pw-ap" className={labelCls}>Leave approver (if not the manager)</label>
                  <select id="pw-ap" name="approver_id" className={inputCls} defaultValue={pw?.leave_approver_id ?? ""}>
                    <option value="">The manager</option>
                    {staff.filter((s) => s.id !== person.id).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="pw-dev" className={labelCls}>Code on the punch machine</label>
                  <input id="pw-dev" name="device_code" maxLength={40} defaultValue={pw?.device_code ?? ""} placeholder="Leave empty to use the employee number" className={inputBase + " w-full"} />
                </div>
                <div className="flex gap-2">
                  <Submit className={btnPrimary} pending="Saving">Save</Submit>
                  <a href="/attendance/shifts" className={btnGhost}>Close</a>
                </div>
              </ActionForm>
            ) : <p className="text-[13.5px] text-cx-muted">Choose Edit on a person to set their vacation-staff flag, holiday calendar, approver and punch-machine code.</p>}
          </Section>
        </div>
      </div>
      <p className="mt-3 text-[12.5px] text-cx-faint">Shown as on {fmtDate(today)}. A change of shift applies to punches from now on; days already worked out keep their late and early marks.</p>
    </div>
  );
}
