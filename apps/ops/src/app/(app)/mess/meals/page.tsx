import Link from "next/link";
import { CameraSubmit } from "@/components/camera-scan";
import { messScope, MEALS, MEAL_LABEL, DIET_LABEL, AVOID_LABEL, SERVICE_LABEL, mealNow, rupees, type Meal } from "@/lib/mess/data";
import { addDays, fmtShort, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, inputBase, labelCls, btnPrimary, btnGhost, btnQuiet, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { TickBar } from "@/components/tick-bar";
import { addGuest, mark, removeGuest, scan } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Meals" };

type Row = { student_id: number; name: string; admission_no: string; room: string | null; diet: string; avoid: string[]; status: string | null; away: boolean; sick: string | null };
type Guest = { id: number; meal: string; guest_name: string; guests: number; rate: number; bill_student: string | null; paid_cash: boolean; note: string | null };

// The counter: scan ID cards (or type the admission number), or tick the list; guests are written down here too.
export default async function Meals({ searchParams }: { searchParams: Promise<{ m?: string; meal?: string; day?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Meals" /><NoMess /></>;
  const today = todayIST();
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= addDays(today, 7) && sp.day >= addDays(today, -31) ? sp.day : today;
  const meal: Meal = MEALS.some(([k]) => k === sp.meal) ? (sp.meal as Meal) : mealNow();
  const [{ data }, { data: g }] = await Promise.all([
    s.ldb.rpc("ops_mess_meal_sheet", { p_mess: s.mess.unit_id, p_day: day, p_meal: meal }),
    s.ldb.rpc("ops_mess_guests", { p_mess: s.mess.unit_id, p_day: day }),
  ]);
  const rows = (data ?? []) as Row[];
  const guests = ((g ?? []) as Guest[]).filter((x) => x.meal === meal);
  const served = rows.filter((r) => r.status === "present").length;
  const expected = rows.filter((r) => !r.away && r.status !== "skipped").length;
  const editable = s.canAct && day <= today && day >= addDays(today, -3);
  const q = (o: { meal?: string; day?: string }) => `/mess/meals${s.qs}&meal=${o.meal ?? meal}&day=${o.day ?? day}`;
  return (
    <>
      <PageHeader title="Meals" phone sub={`${MEAL_LABEL[meal]}, ${fmtShort(day)}: ${served} of ${expected} served${guests.length ? `, ${guests.reduce((n, x) => n + x.guests, 0)} guests` : ""}`}>
        <Link href={q({ day: addDays(day, -1) })} className={btnGhost}>Day before</Link>
        {day !== today && <Link href={q({ day: today })} className={btnGhost}>Today</Link>}
      </PageHeader>
      <MessFrame s={s} at="/meals" />
      <div className="mb-3 flex flex-wrap gap-1.5 text-[13px]">
        {MEALS.map(([k, l]) => <Link key={k} href={q({ meal: k })} className={`rounded-md px-2.5 py-1 ${meal === k ? "bg-cx-raised font-medium text-cx-text" : "text-cx-text-2 hover:text-cx-text"}`}>{l}</Link>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 rounded-[10px] border border-cx-line bg-cx-card">
          {rows.length ? (
            <ActionForm action={mark}>
              <Hidden name="mess" value={s.mess.unit_id} /><Hidden name="day" value={day} /><Hidden name="meal" value={meal} />
              <ul className="divide-y divide-cx-line">
                {rows.map((r) => (
                  <li key={r.student_id}>
                  {/* the whole row is the tap target (phones); "tick everyone expected" leaves out those away or skipping */}
                  <label className={`flex flex-wrap items-center gap-3 px-5 py-2.5 text-[13.5px] ${editable ? "cursor-pointer hover:bg-cx-raised" : ""}`}>
                    {editable ? <input type="checkbox" name="present" value={r.student_id} defaultChecked={r.status === "present"} data-skip={r.away || r.status === "skipped" ? "1" : undefined} aria-label={`${r.name} served`} className="h-4 w-4" /> : null}
                    <span className="min-w-0 flex-1 truncate text-cx-text">{r.name} <span className="text-cx-muted">· {r.admission_no}{r.room ? ` · ${r.room}` : ""}</span></span>
                    <span className="text-[12.5px] text-cx-text-2">{DIET_LABEL[r.diet] ?? r.diet}{r.avoid.length ? `, no ${r.avoid.map((a) => AVOID_LABEL[a] ?? a).join(", ").toLowerCase()}` : ""}</span>
                    {r.sick && <Status tone="warn">{SERVICE_LABEL[r.sick]}</Status>}
                    {r.away && <Status tone="off">Away on a pass</Status>}
                    {r.status === "skipped" && <Status tone="off">Skipped</Status>}
                    {!editable && r.status === "present" && <Status tone="ok">Served</Status>}
                  </label>
                  </li>
                ))}
              </ul>
              {editable && (
                <TickBar name="present" text="{n} ticked as served" all="Tick everyone expected" none="Untick all">
                  <Submit className={btnPrimary} pending="Saving">Save ticks</Submit>
                </TickBar>
              )}
            </ActionForm>
          ) : <Empty>Nobody on the plan for this meal. Add students under Members.</Empty>}
        </div>
        <div className="order-first space-y-4 lg:order-none">
          {s.canAct && day === today && (
            <Section title="Scan" desc="Scan the ID card, or type the admission number.">
              <ActionForm action={scan} reset>
                <Hidden name="mess" value={s.mess.unit_id} /><Hidden name="meal" value={meal} />
                <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">ID card or admission number <input required name="code" autoFocus autoComplete="off" placeholder="Scan or type" aria-label="ID card or admission number" className={inputCls} /></label>
                <CameraSubmit field="code" label="Scan with camera" />
              </ActionForm>
            </Section>
          )}
          <Section title="Guests">
            {guests.length ? (
              <ul className="mb-3 space-y-1.5 text-[13px]">
                {guests.map((x) => (
                  <li key={x.id} className="flex items-center gap-2">
                    <span className="flex-1 text-cx-text">{x.guest_name}{x.guests > 1 ? ` (${x.guests})` : ""} <span className="text-cx-muted">· {x.bill_student ? `billed to ${x.bill_student}` : x.paid_cash ? "paid cash" : "free"} · {rupees(x.rate * x.guests)}</span></span>
                    {editable && <ActionForm action={removeGuest}><Hidden name="id" value={x.id} /><Submit className={btnQuiet} pending="Removing">Remove</Submit></ActionForm>}
                  </li>
                ))}
              </ul>
            ) : <p className="mb-3 text-[13px] text-cx-muted">No guests.</p>}
            {s.canAct && (
              <ActionForm action={addGuest} className="space-y-2.5" reset>
                <Hidden name="mess" value={s.mess.unit_id} /><Hidden name="day" value={day} /><Hidden name="meal" value={meal} />
                <div className="grid grid-cols-[1fr_72px] gap-2">
                  <div><label className={labelCls} htmlFor="gname">Guest</label><input id="gname" name="name" maxLength={80} required className={inputCls} /></div>
                  <div><label className={labelCls} htmlFor="gcount">How many</label><input id="gcount" name="guests" type="number" min={1} max={50} defaultValue={1} className={inputCls} /></div>
                </div>
                <div><label className={labelCls} htmlFor="pay">Paid by</label>
                  <select id="pay" name="pay" className={inputCls} defaultValue="cash"><option value="cash">Paid in cash</option><option value="student">Billed to a student</option><option value="free">Free (official guest)</option></select></div>
                <div><label className={labelCls} htmlFor="gstudent">Student (when billed)</label>
                  <select id="gstudent" name="student" className={`${inputBase} w-full`} defaultValue=""><option value="">None</option>{rows.map((r) => <option key={r.student_id} value={r.student_id}>{r.name}</option>)}</select></div>
                <Submit className={`${btnGhost} w-full`} pending="Saving">Add guest</Submit>
              </ActionForm>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
