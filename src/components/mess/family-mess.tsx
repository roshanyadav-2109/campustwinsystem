"use client";
// A student's mess (Eternity Operations 0316, 0908): today's coupon beside this month, the week's menu with skipping a planned meal,
// then coupons, sick meals (no reason asked, no health details) and bills. A coupon's QR shows only on its own day and login.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { askSickMeals, cancelSickMeals, skipMeal } from "@/app/dashboard/hostel/family-actions";
import type { CouponView } from "@/components/mess/coupons";
import { addDays, dayName, MealPick, mealNames, MEALS } from "@/components/mess/join";
import { Qr } from "@/components/students/digital-id-card";
import { AskButton } from "@/components/student/ask-button";
import { Facts, None, PanelButton, Records } from "@/components/student/record-list";
import { Btn, Card, Fld, Input, Note, Select } from "@/ui/parts";
import { Icon, Sign, StateButton } from "@/ui/kit";
import { RateMeal, type RatedMeal } from "@/components/mess/rate-meal";

export type MyMess = {
  plan: { mess_id: number; mess: string; from: string; to: string | null; meals: number } | null;
  diet: { diet: string; avoid: string[] | null } | null;
  month: { served: number; skipped: number } | null;
  skips: { day: string; meal: string }[];
  bills: { month: string; mess: string; meals: number; amount: number; status: string; invoice_id: number | null }[];
};
export type MenuRow = { on_date: string; meal: string; items: string[]; veg: boolean; note: string | null };
export type SickRow = { id: number; from_date: string; to_date: string; meals: number; service: string; status: string; created_at: string };

const monthName = (s: string) => new Date(`${s.slice(0, 7)}-01T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" });
const time = (s: string) => new Date(s).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
const rs = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
const SICK: Record<string, string> = { requested: "Waiting", accepted: "Accepted", declined: "Declined", cancelled: "Cancelled", done: "Done" };
const SERVICE: Record<string, string> = { room_delivery: "Meals to the room", light_diet: "Light diet", both: "Light diet, to the room" };
const COUPON: Record<string, string> = { locked: "Opens at 12 AM", used: "Used", void: "Skipped, or the mess is closed", expired: "Expired", open: "Valid today" };

export function FamilyMess({ studentId, today, from, week, mess, menu, sick, coupons, childQ, rated }: {
  studentId: number; today: string; from: string; week: number; mess: MyMess; menu: MenuRow[]; sick: SickRow[]; coupons: CouponView | null; childQ: string; rated: RatedMeal[] | null;
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const plan = mess.plan;
  if (!plan) return <None>Not on a mess plan now.</None>;
  const skipped = new Set(mess.skips.map((s) => `${s.day}|${s.meal}`));
  const byDay = new Map(menu.map((m) => [`${m.on_date}|${m.meal}`, m]));
  const planned = (d: string, bit: number) => (plan.meals & bit) > 0 && plan.from <= d && (!plan.to || plan.to >= d);
  const skip = (d: string, k: string, on: boolean) => start(async () => { const r = await skipMeal(studentId, d, k, on); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved" } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });

  const all = coupons?.coupons ?? [], closures = coupons?.closures ?? [], day0 = coupons?.today ?? today;
  const todays = all.filter((c) => c.day === day0);
  const shut = (d: string) => closures.filter((c) => c.from <= d && c.to >= d);
  const win = (mask: number) => MEALS.filter(([, , b]) => (mask & b) > 0).map(([k, l]): [string, string] => [l, `${coupons?.windows?.[k]?.[0] ?? ""} to ${coupons?.windows?.[k]?.[1] ?? ""}`]);
  const other = [...all.filter((c) => c.day > day0), ...all.filter((c) => c.day < day0).reverse()];
  const said = (c: (typeof all)[number]) => (c.day < day0 ? (c.used ? `Used, ${mealNames(c.used).toLowerCase()}` : COUPON[c.state] ?? c.state)
    : shut(c.day).length ? `Mess closed, ${shut(c.day).map((x) => x.reason).join("; ")}` : c.void ? `Skipped, ${mealNames(c.void).toLowerCase()}` : COUPON.locked);
  const usesCoupons = !!coupons && (all.length > 0 || closures.length > 0 || coupons.scan_accepts === "coupon");
  return (
    <div className="space-y-9">
      <div>
        {closures.filter((c) => c.to >= day0).map((c, i) => <p key={i} className="kc-warn mb-4"><Icon name="warning-circle" size={18} />Mess closed {c.from <= day0 ? "today" : `${dayName(c.from)}${c.to !== c.from ? ` to ${dayName(c.to)}` : ""}`} ({mealNames(c.meals).toLowerCase()}). {c.reason}</p>)}
        <div className={`grid items-start gap-4 ${usesCoupons ? "lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)]" : "max-w-[620px]"}`}>
          {usesCoupons && (
            <Card title="Today's coupon">
              {todays.length === 0 ? <p>{all.length ? "No coupon for today." : "No meal coupons yet. Your mess office makes them."}</p> : (
                <ul className="space-y-5">{todays.map((c) => {
                  const left = c.meals & ~(c.used | c.void);
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-5">
                      {c.token && coupons?.self && <span className="rounded-[8px] bg-white p-3"><Qr data={`CTM:${c.token}`} size={180} /></span>}
                      <span className="min-w-0 flex-1 space-y-3"><b className="block text-[18px] font-semibold">{mealNames(left || c.meals)}</b>
                        {c.state === "open" ? <><span className="block">Show it at the counter. Good once for each meal.</span><Facts facts={win(left)} />{!coupons?.self && <span className="block">The code shows only on the student&apos;s own login.</span>}</>
                          : <span className="block">{COUPON[c.state] ?? c.state}{c.state === "used" && c.used_at ? ` at ${time(c.used_at)}` : ""}</span>}</span>
                    </li>
                  );
                })}</ul>
              )}
            </Card>
          )}
          <Card title={plan.mess}>
            <Facts facts={[["Eaten this month", mess.month?.served ?? 0], ["Skipped this month", mess.month?.skipped ?? 0], ["Meals", mealNames(plan.meals) || "None"], ["Until", plan.to && dayName(plan.to)], ["Diet", mess.diet && mess.diet.diet.replace(/_/g, " ")]]} />
          </Card>
        </div>
      </div>

      <section>
        <div className="mb-3 flex min-h-9 flex-wrap items-center gap-2"><h2 className="t-h2 mr-auto text-ink-900">{week === 0 ? "Menu this week" : `Menu from ${dayName(from)}`}</h2>
          {rated && <PanelButton kind="primary" size={28} label="Rate a meal"><RateMeal studentId={studentId} meals={rated} /></PanelButton>}
          {week > 0 && <Btn size={28} href={`?tab=mess${childQ}&week=${week - 1}`}>Earlier week</Btn>}{week < 3 && <Btn size={28} href={`?tab=mess${childQ}&week=${week + 1}`}>Next week</Btn>}</div>
        {msg && <div className="mb-3"><Note ok={msg.ok}>{msg.text}</Note></div>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] table-fixed" aria-label="Menu">
            <thead><tr><th scope="col" className="w-[13%] text-left">Day</th>{MEALS.map(([k, l]) => <th key={k} scope="col" className="text-left">{l}</th>)}</tr></thead>
            <tbody>{Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => (
              <tr key={d}>
                <th scope="row" className="text-left">{d === today ? "Today" : dayName(d)}</th>
                {MEALS.map(([k, l, bit]) => {
                  const m = byDay.get(`${d}|${k}`), off = skipped.has(`${d}|${k}`);
                  return (
                    <td key={k} className="align-top">
                      <span className="flex items-start gap-2"><span className="min-w-0 flex-1">{m ? <span className={off ? "line-through" : undefined}>{m.items.join(", ")}{m.veg ? "" : " (non-veg)"}</span> : "Not set"}{off && <b className="block font-semibold">Skipped</b>}</span>
                        {planned(d, bit) && d >= today && <Btn size={28} kind="quiet" disabled={pending} aria-label={`${off ? "Undo the skip of" : "Skip"} ${l.toLowerCase()}, ${dayName(d)}`} onClick={() => skip(d, k, !off)}>{off ? "Undo" : "Skip"}</Btn>}</span>
                    </td>
                  );
                })}
              </tr>))}</tbody>
          </table>
        </div>
      </section>

      {other.length > 0 && (
        <Records label="Other coupons" title="Other coupons" size={10} filters={[{ key: "when", label: "Show", start: other.some((c) => c.day > day0) ? "next" : "", options: [{ value: "", label: "All" }, { value: "next", label: "Coming days" }, { value: "past", label: "Last week" }] }]}
          columns={[{ label: "Day", width: "20%" }, { label: "Meals", width: "36%" }, { label: "Status" }]}
          rows={other.map((c) => ({ id: c.id, name: dayName(c.day), tags: { when: c.day > day0 ? "next" : "past" }, cells: [dayName(c.day), mealNames(c.meals), said(c)], body: <Facts facts={[["Status", said(c)], ["Meals", mealNames(c.meals)], ["Used", c.used ? mealNames(c.used) : null], ["Skipped", c.void ? mealNames(c.void) : null]]} /> }))} />
      )}
      <Records label="Sick meals" title="Sick meals" none="No sick meals asked for." size={10} right={<PanelButton kind="secondary" size={28} label="Ask for sick meals"><AskSick studentId={studentId} today={today} /></PanelButton>}
        columns={[{ label: "From", width: "17%" }, { label: "Until", width: "17%" }, { label: "What" }, { label: "Meals", width: "26%", wide: true }, { label: "Status", width: "14%" }]}
        rows={sick.map((s) => { const st = s.status === "accepted" || s.status === "done" ? <span className="kc-word"><Sign kind="ok" size={18} />{SICK[s.status]}</span> : s.status === "declined" ? <span className="kc-word"><Sign kind="no" size={18} />Declined</span> : SICK[s.status] ?? s.status, what = SERVICE[s.service] ?? s.service;
          return { id: s.id, name: what, cells: [dayName(s.from_date), dayName(s.to_date), what, mealNames(s.meals), <span key="s">{st}</span>], body: <Facts facts={[["Status", st], ["From", dayName(s.from_date)], ["Until", dayName(s.to_date)], ["Meals", mealNames(s.meals)]]} />,
            foot: ["requested", "accepted"].includes(s.status) && s.to_date >= today ? <AskButton label="Cancel these meals" ask="Cancel these sick meals?" confirm="Cancel the meals" act={() => cancelSickMeals(s.id)} /> : undefined }; })} />
      <Records label="Mess bills" title="Mess bills" none="No mess bills yet" size={10}
        columns={[{ label: "Month", width: "24%" }, { label: "Mess" }, { label: "Meals", width: "14%", align: "right" }, { label: "Amount", width: "18%", align: "right" }]}
        rows={mess.bills.map((b) => ({ id: `${b.month}-${b.mess}`, name: monthName(b.month), cells: [monthName(b.month), b.mess, b.meals, rs(b.amount)], body: <Facts facts={[["Mess", b.mess], ["Meals", b.meals], ["Amount", rs(b.amount)]]} />, foot: b.invoice_id ? <Btn href="/dashboard/fees">Open Fees</Btn> : undefined }))} />
    </div>
  );
}

function AskSick({ studentId, today }: { studentId: number; today: string }) {
  const router = useRouter();
  const [f, setF] = useState({ from: today, to: today, meals: 15, service: "room_delivery" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await askSickMeals(studentId, f.from, f.to, f.meals, f.service); setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error }); if (r.ok) router.refresh(); }); }}>
      <p>For up to 15 days. No reason is asked.</p>
      <div className="grid grid-cols-2 gap-3">
        <Fld label="From" htmlFor="sm-from"><Input id="sm-from" required type="date" min={addDays(today, -1)} max={addDays(today, 14)} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} /></Fld>
        <Fld label="Until" htmlFor="sm-to"><Input id="sm-to" required type="date" min={f.from} max={f.from ? addDays(f.from, 14) : undefined} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Fld>
      </div>
      <Fld label="What you need" htmlFor="sm-what"><Select id="sm-what" required value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })}>{Object.entries(SERVICE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Fld>
      <MealPick value={f.meals} onChange={(meals) => setF({ ...f, meals })} />
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Ask the mess" working="Sending" done="Sent" disabled={!f.from || !f.to || f.meals < 1} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}
