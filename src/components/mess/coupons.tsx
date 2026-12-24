"use client";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Qr } from "@/components/students/digital-id-card";

// Meal coupons on CampusTwin (Eternity Operations 0908). A coupon's QR shows only on its own day (from 12 AM); before that it says
// when it opens, after it is expired. The counter checks the code and the meal time. Parents see the coupons without the QR.
export type CouponView = {
  mess: string | null; self?: boolean; today?: string; windows?: Record<string, [string, string]>; scan_accepts?: string;
  coupons?: { id: number; day: string; meals: number; used: number; void: number; used_at: string | null; state: string; token: string | null }[];
  closures?: { from: string; to: string; meals: number; reason: string }[];
};

const MEALS = [["breakfast", "Breakfast", 1], ["lunch", "Lunch", 2], ["snacks", "Snacks", 4], ["dinner", "Dinner", 8]] as const;
const mealNames = (mask: number) => MEALS.filter(([, , b]) => (mask & b) > 0).map(([, l]) => l).join(", ");
const day = (s: string) => new Date(`${s}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
const time = (s: string) => new Date(s).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
const STATE: Record<string, string> = { locked: "Opens at 12 AM", used: "Used", void: "Void (skipped or mess closed)", expired: "Expired", open: "Valid today" };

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
