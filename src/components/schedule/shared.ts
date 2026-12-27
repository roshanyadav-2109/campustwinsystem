// Small helpers shared by the schedule components (no React here).

// "13:25" -> "1:25 pm"
export function fmtTime(t: string): string {
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return t;
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m ?? 0).padStart(2, "0")} ${suffix}`;
}
export const fmtRange = (a: string, b: string) => `${fmtTime(a)} – ${fmtTime(b)}`;

export const DAYS = [
  { n: 1, short: "Mon", long: "Monday" },
  { n: 2, short: "Tue", long: "Tuesday" },
  { n: 3, short: "Wed", long: "Wednesday" },
  { n: 4, short: "Thu", long: "Thursday" },
  { n: 5, short: "Fri", long: "Friday" },
  { n: 6, short: "Sat", long: "Saturday" },
] as const;

export type Period = { period_no: number; label: string; start_time: string; end_time: string; is_break: boolean };
export type SlotRow = {
  id: number;
  section_id: number;
  day_of_week: number;
  period_no: number;
  subject_id: number | null;
  staff_id: number | null;
  room: string | null;
  group_id?: number | null;
  extra?: { subject_id: number; staff_id: number | null }[] | null;
};
export type Named = { id: number; name: string };

// What one cell of the week grid shows.
export type GridCell = { title: string; sub?: string; room?: string | null; tint?: number; /** the teachers named in sub, for the details panel */ staff?: Named[] };
export type GridCells = Record<string, GridCell>; // key: `${day}-${period}`
export const cellKey = (day: number, period: number) => `${day}-${period}`;

/** Each subject (or class, in a teacher's week) has one light colour all week, so the eye finds it (owner, 27 Dec 2026). */
export function subjectTones(cells: GridCells): (title: string) => number {
  const names = [...new Set(Object.values(cells).flatMap((c) => (c ? [c.title] : [])))].sort();
  return (title) => Math.max(0, names.indexOf(title)) % 8;
}
