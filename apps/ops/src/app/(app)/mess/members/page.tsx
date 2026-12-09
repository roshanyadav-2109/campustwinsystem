import Link from "next/link";
import { messScope, MEALS, DIETS, AVOID, DIET_LABEL, AVOID_LABEL, mealsText } from "@/lib/mess/data";
import { getHostels } from "@/lib/hostel/data";
import { seesArea } from "@/lib/context";
import { fmtDate, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, inputBase, labelCls, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { changePlan, decideJoin, endPlan, enrol, setDiet } from "../actions";
import { Hidden, MessFrame, NoMess } from "../parts";

export const metadata = { title: "Mess members" };

type P = { plan_id: number; student_id: number; name: string; admission_no: string; room: string | null; from_date: string; to_date: string | null; meals: number; diet: string; avoid: string[] };
type Join = { id: number; student_id: number; name: string; admission_no: string; class_label: string | null; room: string | null; from_date: string; meals: number; note: string | null };
type Found = { student_id: number; name: string; admission_no: string; class_label: string | null; hostel: string | null; mess: string | null };

// Who eats here (meal plans), and each one's coarse diet. No medical notes: allergies that need care stay with the nurse.
export default async function Members({ searchParams }: { searchParams: Promise<{ m?: string; q?: string; all?: string }> }) {
  const sp = await searchParams;
  const s = await messScope(sp);
  if (!s.mess) return <><PageHeader title="Members" /><NoMess /></>;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const [{ data }, found, hostels, { data: jr }] = await Promise.all([
    s.ldb.rpc("ops_mess_members", { p_mess: s.mess.unit_id, p_all: sp.all === "1" }),
    q.length >= 2 && s.canAct ? s.ldb.rpc("ops_mess_find_students", { p_q: q }) : Promise.resolve({ data: [] }),
    s.canAct && seesArea(s.ctx, "hostel") ? getHostels(s.ctx) : Promise.resolve([]),
    s.ldb.rpc("ops_mess_join_requests", { p_mess: s.mess.unit_id, p_open: true }),
  ]);
  const joins = (jr ?? []) as Join[];
  const plans = (data ?? []) as P[];
  // the hostels to enrol from: those the person works in, and the hostel this mess serves (set by the mess head)
  const fromHostels = [...hostels.map((h) => ({ id: h.hostel_id, name: h.name }))];
  if (s.mess.hostel_id && !fromHostels.some((h) => h.id === s.mess!.hostel_id)) fromHostels.push({ id: s.mess.hostel_id, name: s.mess.hostel_name ?? "This mess's hostel" });
  const results = (found.data ?? []) as Found[];
  const today = todayIST();
  const mealBoxes = (def = 15) => (
    <div className="flex flex-wrap gap-3 text-[13px]">{MEALS.map(([k, l, b]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="meals" value={b} defaultChecked={(def & b) > 0} />{l}</label>)}</div>
  );
  return (
    <>
      <PageHeader title="Members" sub={`${plans.filter((p) => !p.to_date || p.to_date >= today).length} on the plan.`}>
        <Link href={`/mess/members${s.qs}${sp.all === "1" ? "" : "&all=1"}`} className="text-[13px] font-medium text-cx-link hover:underline">{sp.all === "1" ? "Current only" : "Show ended plans"}</Link>
      </PageHeader>
      <MessFrame s={s} at="/members" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush>
          {plans.length ? (
            <ul className="divide-y divide-cx-line">
              {plans.map((p) => (
                <li key={p.plan_id} className="px-5 py-2.5 text-[13.5px]">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-medium text-cx-text">{p.name}</span>
                    <span className="text-[12.5px] text-cx-muted">{p.admission_no}{p.room ? ` · ${p.room}` : ""} · {mealsText(p.meals)} · from {fmtDate(p.from_date)}{p.to_date ? ` to ${fmtDate(p.to_date)}` : ""}</span>
                    <span className="ml-auto text-[12.5px] text-cx-text-2">{DIET_LABEL[p.diet] ?? p.diet}{p.avoid.length ? `, no ${p.avoid.map((a) => AVOID_LABEL[a] ?? a).join(", ").toLowerCase()}` : ""}</span>
                  </div>
                  {s.canAct && (!p.to_date || p.to_date >= today) && (
                    <details className="mt-1.5"><summary className="cursor-pointer text-[13px] text-cx-muted">Change</summary>
                      <div className="mt-2 space-y-2.5">
                        <ActionForm action={setDiet} className="space-y-1.5">
                          <Hidden name="student" value={p.student_id} />
                          <div className="flex flex-wrap items-center gap-2">
                            <select name="diet" defaultValue={p.diet} aria-label="Diet" className={`${inputBase} w-40`}>{DIETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                            {AVOID.map(([k, l]) => <label key={k} className="flex items-center gap-1 text-[12.5px]"><input type="checkbox" name="avoid" value={k} defaultChecked={p.avoid.includes(k)} />{l}</label>)}
                            <Submit className={btnGhost} pending="Saving">Save diet</Submit>
                          </div>
                        </ActionForm>
                        {!p.to_date && (
                          <ActionForm action={changePlan} className="flex flex-wrap items-center gap-2">
                            <Hidden name="plan" value={p.plan_id} />{mealBoxes(p.meals)}
                            <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">From <input required type="date" name="from" defaultValue={today} aria-label="From" className={`${inputBase} w-36`} /></label>
                            <Submit className={btnGhost} pending="Saving">Change meals</Submit>
                          </ActionForm>
                        )}
                        <ActionForm action={endPlan} className="flex flex-wrap items-center gap-2">
                          <Hidden name="plan" value={p.plan_id} />
                          <span className="text-[13px] text-cx-text-2">Last day</span>
                          <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Last day <input required type="date" name="to" defaultValue={today} aria-label="Last day" className={`${inputBase} w-36`} /></label>
                          <Submit className={btnGhost} pending="Saving">End plan</Submit>
                        </ActionForm>
                      </div>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>Nobody on the plan yet.</Empty>}
        </Section>
        {s.canAct && (
          <div className="space-y-4">
            {joins.length > 0 && (
              <Section title="Asked to join" desc="Students who asked from CampusTwin. Approving puts them on the plan.">
                <ul className="space-y-3 text-[13px]">{joins.map((r) => (
                  <li key={r.id} className="space-y-1.5">
                    <p><span className="font-medium text-cx-text">{r.name}</span> <span className="text-cx-muted">· {r.admission_no}{r.class_label ? ` · ${r.class_label}` : ""}{r.room ? ` · ${r.room}` : ""}</span></p>
                    <p className="text-cx-text-2">{mealsText(r.meals)} from {fmtDate(r.from_date)}{r.note ? `: ${r.note}` : ""}</p>
                    <div className="flex flex-wrap gap-2">
                      <ActionForm action={decideJoin}><Hidden name="id" value={r.id} /><Hidden name="step" value="approve" /><Submit className={btnPrimary} pending="Saving">Approve</Submit></ActionForm>
                      <ActionForm action={decideJoin} className="flex gap-2"><Hidden name="id" value={r.id} /><Hidden name="step" value="decline" />
                        <input name="note" required minLength={3} maxLength={200} placeholder="Reason (required)" aria-label="Reason for declining" className={`${inputBase} w-40`} />
                        <Submit className={btnGhost} pending="Saving">Decline</Submit></ActionForm>
                    </div>
                  </li>))}</ul>
              </Section>
            )}
            <Section title="Put students on the plan">
              <form className="mb-3 flex gap-2" action="/mess/members">
                <Hidden name="m" value={s.mess.unit_id} />
                <input name="q" defaultValue={q} placeholder="Student name or admission no." aria-label="Find a student" className={`${inputBase} min-w-0 flex-1`} />
                <button className={btnGhost}>Find</button>
              </form>
              {q.length >= 2 && !results.length && <p className="mb-3 text-[13px] text-cx-muted">No student found.</p>}
              {results.length > 0 && (
                <ActionForm action={enrol} className="space-y-3">
                  <Hidden name="mess" value={s.mess.unit_id} />
                  <ul className="space-y-1 text-[13px]">{results.map((r) => (
                    <li key={r.student_id}><label className="flex items-center gap-2"><input type="checkbox" name="student" value={r.student_id} disabled={!!r.mess} />
                      <span>{r.name} <span className="text-cx-muted">· {r.admission_no}{r.class_label ? ` · ${r.class_label}` : ""}{r.hostel ? ` · ${r.hostel}` : ""}{r.mess ? ` (on ${r.mess})` : ""}</span></span></label></li>))}</ul>
                  {mealBoxes()}
                  <div><label className={labelCls} htmlFor="from1">From</label><input id="from1" name="from" type="date" required defaultValue={today} className={inputCls} /></div>
                  <Submit className={`${btnPrimary} w-full`} pending="Saving">Put on the plan</Submit>
                </ActionForm>
              )}
            </Section>
            {fromHostels.length > 0 && (
              <Section title="Whole hostel" desc="Every resident today who is not on a plan yet.">
                <ActionForm action={enrol} className="space-y-3">
                  <Hidden name="mess" value={s.mess.unit_id} />
                  <select name="hostel" aria-label="Hostel" className={inputCls}>{fromHostels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
                  {mealBoxes()}
                  <div><label className={labelCls} htmlFor="from2">From</label><input id="from2" name="from" type="date" required defaultValue={today} className={inputCls} /></div>
                  <Submit className={`${btnGhost} w-full`} pending="Saving">Put residents on the plan</Submit>
                </ActionForm>
              </Section>
            )}
          </div>
        )}
      </div>
    </>
  );
}
