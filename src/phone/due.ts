// The last day of a piece of work in the words one says: late and today in red, tomorrow in amber, a later day plain.
export type Due = { text: string; tone?: "bad" | "soon" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (iso: string) => `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]}`;
/** today in India, yyyy-mm-dd */
export const indiaToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
export function dueIn(due: string, today = indiaToday()): Due {
  const days = Math.round((Date.parse(due.slice(0, 10)) - Date.parse(today)) / 86_400_000);
  if (days < 0) return { text: `Overdue, ${short(due)}`, tone: "bad" };
  if (days === 0) return { text: "Due today", tone: "bad" };
  if (days === 1) return { text: "Due tomorrow", tone: "soon" };
  return { text: `Due ${short(due)}` };
}
