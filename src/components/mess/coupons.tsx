"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Qr } from "@/components/students/digital-id-card";
import { askToJoinMess, cancelJoinMess } from "@/app/dashboard/hostel/family-actions";

// Meal coupons on CampusTwin (Eternity Operations 0908). A coupon's QR shows only on its own day (from 12 AM); before that it says
// when it opens, after it is expired. The counter checks the code and the meal time. Parents see the coupons without the QR.
export type CouponView = {
  mess: string | null; self?: boolean; today?: string; windows?: Record<string, [string, string]>; scan_accepts?: string;
  coupons?: { id: number; day: string; meals: number; used: number; void: number; used_at: string | null; state: string; token: string | null }[];
  closures?: { from: string; to: string; meals: number; reason: string }[];
};
export type MessOptions = {
  messes: { id: number; name: string; hostel: string | null; billing: string; monthly: number; rates: number[]; meals: number; requests: boolean }[];
  request: { id: number; mess: string; from: string; meals: number; status: string; note: string | null; at: string } | null;
};

const MEALS = [["breakfast", "Breakfast", 1], ["lunch", "Lunch", 2], ["snacks", "Snacks", 4], ["dinner", "Dinner", 8]] as const;
const mealNames = (mask: number) => MEALS.filter(([, , b]) => (mask & b) > 0).map(([, l]) => l).join(", ");
const day = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
const time = (s: string) => new Date(s).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
const addDays = (s: string, n: number) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const STATE: Record<string, string> = { locked: "Opens at 12 AM", used: "Used", void: "Void (skipped or mess closed)", expired: "Expired", open: "Valid today" };
type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const Req = () => <span data-req className="text-down" aria-hidden="true"> *</span>;

export function MessCoupons({ v }: { v: CouponView }) {
  const today = v.today ?? "";
  const coupons = v.coupons ?? [];
  const closures = v.closures ?? [];
  const windows = v.windows ?? {};
  const todays = coupons.filter((c) => c.day === today);
  const closedToday = closures.filter((c) => c.from <= today && c.to >= today);
  const later = coupons.filter((c) => c.day > today);
  const earlier = coupons.filter((c) => c.day < today).reverse();
  const win = (mask: number) => MEALS.filter(([, , b]) => (mask & b) > 0).map(([k, l]) => `${l} ${windows[k]?.[0] ?? ""} to ${windows[k]?.[1] ?? ""}`).join("; ");
  const closedOn = (d: string) => closures.filter((c) => c.from <= d && c.to >= d);
  if (!coupons.length && !closures.length) {
    return v.scan_accepts === "coupon"
      ? <Card><CardBody className="text-[13px] text-ink-700">No meal coupons yet. The mess office makes them; they appear here.</CardBody></Card>
      : null;
  }
  return (
    <Card>
      <CardHeader title="Meal coupons" />
      <CardBody className="space-y-4 text-[13px]">
        {closedToday.map((c, i) => <p key={i} className="rounded-md border border-[#f0c36d] bg-[#fff8e6] px-3 py-2 text-ink-900">Mess closed today ({mealNames(c.meals).toLowerCase()}): {c.reason}</p>)}
        {todays.length > 0 ? (
          <div className="flex flex-wrap gap-4">
            {todays.map((c) => {
              const left = c.meals & ~(c.used | c.void);
              return (
                <div key={c.id} className="flex flex-col items-center rounded-[10px] border border-hair p-4 text-center">
                  <p className="text-[15px] font-semibold text-ink-900">{mealNames(left || c.meals)}</p>
                  <p className="text-ink-500">{day(c.day)}</p>
                  {c.token && v.self ? (
                    <div className="mt-2"><Qr data={`CTM:${c.token}`} size={220} /></div>
                  ) : (
                    <p className="mt-2 text-ink-700">{STATE[c.state] ?? c.state}{c.state === "used" && c.used_at ? ` at ${time(c.used_at)}` : ""}</p>
                  )}
                  {c.state === "open" && <p className="mt-2 max-w-[240px] text-[12px] text-ink-500">Show at the counter: {win(left)}. Good once per meal.</p>}
                  {c.state === "open" && !v.self && <p className="mt-1 max-w-[240px] text-[12px] text-ink-500">The QR shows only on the student&apos;s own login.</p>}
                </div>
              );
            })}
          </div>
        ) : <p className="text-ink-500">No coupon for today.</p>}
        {later.length > 0 && (
          <div>
            <p className="mb-1 font-medium text-ink-900">Coming days</p>
            <ul className="space-y-1">{later.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 border-t border-hair pt-1">
                <span>{day(c.day)}: {mealNames(c.meals)}</span>
                <span className="text-ink-500">{closedOn(c.day).length ? `Mess closed: ${closedOn(c.day).map((x) => x.reason).join("; ")}` : c.void ? `Skipped: ${mealNames(c.void).toLowerCase()}. ${STATE.locked}` : STATE.locked}</span>
              </li>))}</ul>
          </div>
        )}
        {earlier.length > 0 && (
          <details>
            <summary className="cursor-pointer text-ink-700">Last week</summary>
            <ul className="mt-1 space-y-1">{earlier.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 border-t border-hair pt-1">
                <span>{day(c.day)}: {mealNames(c.meals)}</span>
                <span className="text-ink-500">{c.used ? `Used: ${mealNames(c.used).toLowerCase()}` : STATE[c.state] ?? c.state}</span>
              </li>))}</ul>
          </details>
        )}
        {closures.filter((c) => c.from > today).map((c, i) => <p key={i} className="text-ink-700">Mess closed {day(c.from)}{c.to !== c.from ? ` to ${day(c.to)}` : ""} ({mealNames(c.meals).toLowerCase()}): {c.reason}</p>)}
      </CardBody>
    </Card>
  );
}

// Not on a plan: the campus's messes and their rates; ask to join where the mess takes requests
export function MessJoin({ studentId, today, options }: { studentId: number; today: string; options: MessOptions }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const open = options.messes.filter((m) => m.requests);
  const [f, setF] = useState({ mess: open[0]?.id ?? 0, from: addDays(today, 1), meals: 15, note: "" });
  const done = (r: { ok: true; message?: string } | { ok: false; error: string }) => { setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); if (r.ok) router.refresh(); };
  const req = options.request;
  return (
    <Card>
      <CardHeader title="Mess" />
      <CardBody className="space-y-3 text-[13px]">
        <Note m={msg} />
        <p className="text-ink-700">Not on a mess plan now. Once on a plan, the menu, meal coupons, skipping a meal and the mess bill appear here.</p>
        {options.messes.length > 0 && (
          <table className="w-full"><tbody>{options.messes.map((m) => (
            <tr key={m.id} className="border-t border-hair">
              <td className="py-1.5 pr-2 font-medium text-ink-900">{m.name}{m.hostel ? <span className="block text-[12px] font-normal text-ink-500">{m.hostel}</span> : null}</td>
              <td className="py-1.5 text-ink-700">{m.billing === "flat" ? `₹${Number(m.monthly).toLocaleString("en-IN")} a month` : MEALS.map(([, l, b], i) => ((m.meals & b) > 0 ? `${l} ₹${Number(m.rates[i] ?? 0)}` : "")).filter(Boolean).join(", ")}</td>
              <td className="py-1.5 text-right text-ink-500">{m.requests ? "Takes requests" : "Ask the office"}</td>
            </tr>))}</tbody></table>
        )}
        {req && (
          <p className="text-ink-700">Your request to join {req.mess} from {day(req.from)}: {{ requested: "waiting", approved: "approved", declined: "declined", cancelled: "cancelled" }[req.status] ?? req.status}{req.note ? ` (${req.note})` : ""}.
            {req.status === "requested" && <button type="button" disabled={pending} className="ml-2 text-[12px] text-ink-500 hover:text-down" onClick={() => start(async () => done(await cancelJoinMess(req.id)))}>cancel</button>}</p>
        )}
        {open.length > 0 && req?.status !== "requested" && (
          <div className="flex flex-wrap items-end gap-2">
            <label>Mess<Req /><Select required className="mt-1 h-8" value={f.mess} onChange={(e) => setF({ ...f, mess: Number(e.target.value) })}>{open.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></label>
            <label>From<Req /><Input required type="date" className="mt-1 h-8" min={today} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
            <fieldset className="flex flex-wrap items-center gap-2 pb-1"><legend className="sr-only">Meals</legend>
              {MEALS.map(([k, l, bit]) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={(f.meals & bit) > 0} onChange={(e) => setF({ ...f, meals: e.target.checked ? f.meals | bit : f.meals & ~bit })} />{l}</label>)}
            </fieldset>
            <Textarea className="min-h-10 w-full" placeholder="Note for the mess (optional)" maxLength={300} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
            <Button size="sm" disabled={pending || !f.mess || f.meals < 1 || !f.from} onClick={() => start(async () => done(await askToJoinMess(studentId, f.mess, f.from, f.meals, f.note)))}>Ask to join</Button>
          </div>
        )}
        {!open.length && !req && <p className="text-ink-500">To join a mess, ask the hostel or mess office.</p>}
      </CardBody>
    </Card>
  );
}
