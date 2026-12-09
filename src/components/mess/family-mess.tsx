"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { skipMeal, askSickMeals, cancelSickMeals } from "@/app/dashboard/hostel/family-actions";

// A student's mess on CampusTwin (Eternity Operations 0316): the week's menu, skipping a planned meal before the
// cut-off, sick meals (room delivery or a light diet; no reason asked, no health details), meals this month and bills.
export type MyMess = {
  plan: { mess_id: number; mess: string; from: string; to: string | null; meals: number } | null;
  diet: { diet: string; avoid: string[] | null } | null;
  month: { served: number; skipped: number } | null;
  skips: { day: string; meal: string }[];
  bills: { month: string; mess: string; meals: number; amount: number; status: string; invoice_id: number | null }[];
};
export type MenuRow = { on_date: string; meal: string; items: string[]; veg: boolean; note: string | null };
export type SickRow = { id: number; from_date: string; to_date: string; meals: number; service: string; status: string; created_at: string };

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const MEALS = [["breakfast", "Breakfast", 1], ["lunch", "Lunch", 2], ["snacks", "Snacks", 4], ["dinner", "Dinner", 8]] as const;
const day = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
const monthName = (s: string) => new Date(`${s.slice(0, 7)}-01T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" });
const addDays = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mealNames = (mask: number) => MEALS.filter(([, , b]) => (mask & b) > 0).map(([, l]) => l.toLowerCase()).join(", ");
const SICK_STATUS: Record<string, string> = { requested: "Waiting", accepted: "Accepted", declined: "Declined", cancelled: "Cancelled", done: "Done" };
const SERVICE: Record<string, string> = { room_delivery: "Meals to the room", light_diet: "Light diet", both: "Light diet, to the room" };

export function FamilyMess({ studentId, today, from, week, mess, menu, sick, childQ }: {
  studentId: number; today: string; from: string; week: number; mess: MyMess; menu: MenuRow[]; sick: SickRow[]; childQ: string;
}) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [f, setF] = useState({ from: today, to: today, meals: 15, service: "room_delivery" });
  const router = useRouter();
  const plan = mess.plan;
  const skipped = new Set(mess.skips.map((s) => `${s.day}|${s.meal}`));
  const done = (r: { ok: true; message?: string } | { ok: false; error: string }) => { setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); };
  const planned = (d: string, bit: number) => !!plan && (plan.meals & bit) > 0 && plan.from <= d && (!plan.to || plan.to >= d);

  if (!plan) {
    return (
      <Card><CardBody className="text-[13px] text-ink-700">
        Not on a mess plan now. The mess manager adds hostel residents to a mess; once added, the week&apos;s menu, skipping a meal and the mess bill appear here.
      </CardBody></Card>
    );
  }
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const byDay = new Map<string, MenuRow>();
  for (const m of menu) byDay.set(`${m.on_date}|${m.meal}`, m);
  return (
    <div className="space-y-4 text-[13px]">
      <Note m={msg} />
      <Card>
        <CardHeader title={`${plan.mess}: menu`} />
        <CardBody className="space-y-2">
          <p className="text-ink-500">
            Meals on the plan: {mealNames(plan.meals) || "none"}{plan.to ? `, until ${day(plan.to)}` : ""}.
            {mess.diet ? ` Diet: ${mess.diet.diet.replace(/_/g, " ")}.` : ""} Skip a planned meal ahead of time if you will not eat it; the mess sets how many hours before.
          </p>
          <div className="flex gap-2">
            {week > 0 && <Link prefetch={false} href={`?tab=mess${childQ}&week=${week - 1}`} className="rounded-sm border border-hair px-2 py-1 text-ink-700 hover:bg-panel">Earlier week</Link>}
            {week < 3 && <Link prefetch={false} href={`?tab=mess${childQ}&week=${week + 1}`} className="rounded-sm border border-hair px-2 py-1 text-ink-700 hover:bg-panel">Next week</Link>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead><tr className="text-left text-[12px] text-ink-500"><th className="py-1 pr-2 font-medium">Day</th>{MEALS.map(([, l]) => <th key={l} className="px-2 py-1 font-medium">{l}</th>)}</tr></thead>
              <tbody>{days.map((d) => (
                <tr key={d} className="border-t border-hair align-top">
                  <td className="whitespace-nowrap py-1.5 pr-2 font-medium text-ink-900">{day(d)}</td>
                  {MEALS.map(([k, , bit]) => {
                    const m = byDay.get(`${d}|${k}`);
                    const on = planned(d, bit);
                    const sk = skipped.has(`${d}|${k}`);
                    return (
                      <td key={k} className="px-2 py-1.5">
                        <span className={sk ? "text-ink-500 line-through" : "text-ink-700"}>{m ? m.items.join(", ") : <span className="text-ink-500">Not set</span>}</span>
                        {m && !m.veg && <span className="ml-1 text-[11px] text-ink-500">(non-veg)</span>}
                        {on && d >= today && (
                          <button type="button" disabled={pending} className="block text-[12px] text-[#2a5ee0] hover:underline disabled:opacity-50"
                            onClick={() => start(async () => done(await skipMeal(studentId, d, k, !sk)))}>
                            {sk ? "Undo skip" : "Skip"}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Sick meals" />
        <CardBody className="space-y-3">
          <p className="text-ink-500">Unwell? Ask the mess to send meals to the room or make a light diet, for up to 15 days. No reason is asked.</p>
          <div className="flex flex-wrap items-end gap-2">
            <label>From<Input required type="date" className="mt-1 h-8" aria-label="From" min={addDays(today, -1)} max={addDays(today, 14)} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} /></label>
            <label>To<Input required type="date" className="mt-1 h-8" aria-label="To" min={f.from} max={addDays(f.from, 14)} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
            <label>Needed<Select required className="mt-1 h-8" aria-label="What is needed" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })}>
              {Object.entries(SERVICE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></label>
            <fieldset className="flex flex-wrap items-center gap-2 pb-1">
              <legend className="sr-only">Meals</legend>
              {MEALS.map(([k, l, bit]) => (
                <label key={k} className="flex items-center gap-1">
                  <input type="checkbox" checked={(f.meals & bit) > 0} onChange={(e) => setF({ ...f, meals: e.target.checked ? f.meals | bit : f.meals & ~bit })} />{l}
                </label>))}
            </fieldset>
            <Button size="sm" disabled={pending || !f.from || !f.to || f.meals < 1} onClick={() => start(async () => done(await askSickMeals(studentId, f.from, f.to, f.meals, f.service)))}>Ask the mess</Button>
          </div>
          {sick.length > 0 && (
            <table className="w-full"><tbody>{sick.map((s) => (
              <tr key={s.id} className="border-t border-hair">
                <td className="py-1.5 pr-2">{day(s.from_date)}{s.to_date !== s.from_date ? ` to ${day(s.to_date)}` : ""}<span className="block text-[12px] text-ink-500">{SERVICE[s.service] ?? s.service}: {mealNames(s.meals)}</span></td>
                <td className="px-2 py-1.5">{SICK_STATUS[s.status] ?? s.status}</td>
                <td className="py-1.5 text-right">{["requested", "accepted"].includes(s.status) && s.to_date >= today &&
                  <button type="button" disabled={pending} className="text-[12px] text-ink-500 hover:text-down" onClick={() => start(async () => done(await cancelSickMeals(s.id)))}>cancel</button>}</td>
              </tr>))}</tbody></table>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Meals and bills" />
        <CardBody className="space-y-2">
          <p className="text-ink-700">This month so far: {mess.month?.served ?? 0} meals eaten, {mess.month?.skipped ?? 0} skipped.</p>
          {mess.bills.length === 0 ? <p className="text-ink-500">No mess bills yet. A posted bill also appears in Fees.</p> : (
            <table className="w-full"><tbody>{mess.bills.map((b) => (
              <tr key={`${b.month}-${b.mess}`} className="border-t border-hair">
                <td className="py-1.5 pr-2">{monthName(b.month)}<span className="block text-[12px] text-ink-500">{b.mess} {b.meals} meals</span></td>
                <td className="py-1.5 text-right">₹{Number(b.amount).toLocaleString("en-IN")}</td>
              </tr>))}</tbody></table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
