// Confirmed research of the last five calendar years in one line, for the NAAC and NIRF tables. Amounts are there only for those the
// database gives them to (the IQAC and the research cell).
import type { Count, Kind } from "./types";

export type ResearchTotals = { publications: number; indexed: number; patents: number; projects: number; grants: number | null; consultancy: number; earned: number | null; awards: number; phds: number } | null;
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function researchTotals(rows: Count[]): ResearchTotals {
  const from = new Date().getFullYear() - 4, list = rows.filter((r) => Number(r.year) >= from);
  if (!list.length) return null;
  const of = (k: Kind, sub?: string) => list.filter((r) => r.kind === k && (!sub || r.sub === sub));
  const n = (l: Count[]) => l.reduce((a, r) => a + r.records, 0);
  const cash = (l: Count[]) => (l.some((r) => r.amount != null) ? l.reduce((a, r) => a + Number(r.amount ?? 0), 0) : null);
  return { publications: n(of("publication")), indexed: of("publication").reduce((a, r) => a + r.indexed, 0), patents: n(of("patent")), projects: n(of("project")), grants: cash(of("project")),
    consultancy: n(of("consultancy")), earned: cash(of("consultancy")), awards: n(of("award")), phds: n(of("scholar", "awarded")) };
}
export const researchLine = (r?: ResearchTotals) => (r ? `${r.publications} publications, ${r.patents} patents, ${r.projects} funded projects` : "");
