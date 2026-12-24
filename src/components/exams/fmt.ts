// Dates and times as the exam pages write them. Days come from the database as "2027-01-12", times as "10:00:00".
export const day = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
export const shortDay = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");
export const hm = (t: string | null | undefined) => (t ? t.slice(0, 5) : "");
export const span = (from: string | null | undefined, to: string | null | undefined) => (from ? `${hm(from)}${to ? ` to ${hm(to)}` : ""}` : "");
export const num = (n: number) => Number(n).toLocaleString("en-IN");
export const count = (n: number, word: string) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;
/** Whole days from one day to another. */
export const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
export const inDays = (n: number) => (n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`);
