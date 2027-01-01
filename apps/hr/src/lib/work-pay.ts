// How a person is paid (1182): a fixed month, by the day, hour or class, or an amount that changes every month.
export type Basis = "month" | "day" | "hour" | "class" | "varies";
export const BASIS: [Basis, string][] = [["month", "Same every month"], ["day", "By the day"], ["hour", "By the hour"], ["class", "By the class"], ["varies", "Changes every month"]];
export const basisName = (b: string) => BASIS.find(([k]) => k === b)?.[1] ?? "";
export const rupees = (n: number | null | undefined) => (n == null ? "" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
export const rateText = (b: string, rate: number | null) => (b === "varies" || rate == null ? basisName(b) : `${rupees(rate)} ${b === "hour" ? "an" : "a"} ${b}`);
export const units = (b: string, n: number) => `${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })} ${b === "class" ? (n === 1 ? "class" : "classes") : n === 1 ? b : `${b}s`}`;

export type WorkRow = {
  employee_id: number; code: string; name: string; department: string | null; basis: Exclude<Basis, "month">; rate: number | null;
  /** from attendance, for days and hours */ counted: number | null; counted_amount: number | null; no_time: number | null;
  /** typed for the month */ qty: number | null; amount: number | null; note: string | null;
  last_qty: number | null; last_amount: number | null; locked: boolean; me: boolean;
};
