import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// LINK-D (0591, link campustwin_placement_nirf): graduation outcomes and NAAC 5.2 counts from Eternity Placement.
// The CampusTwin page first asks public.accreditation_placement_ctx() (as the signed-in IQAC reader: link on? which Placement
// organisation?). Only then does the server read Placement's outbound contract (plc.nirf_outcomes, plc.naac_52) with the
// service role, as Placement designed it. Counts only leave this file; student names never reach the browser.
// Kept ten minutes per organisation and year in this Worker copy (Placement logs every service read of 5.2).
// 0611: verified outcomes only (unverified shown apart, never added in); students who left are not in the graduating batch.
export type PlacementFigures = {
  year: number; graduating: number; placed: number; higher: number; entrepreneurs: number; exams: number;
  placedUnverified: number; higherUnverified: number; leftExcluded: number; notCompleted: number;
  programmes: { programme: string; graduating: number; placed: number; higher: number; median: number | null }[];
};
type Nirf = { programme: string; graduating: number; placed: number; placed_unverified: number; higher_studies: number; higher_unverified: number;
  entrepreneurs: number; left_excluded: number; median_salary: number | null; not_completed?: number };
type Naac = { exam_count?: number };

const cache = new Map<string, { at: number; value: Promise<PlacementFigures | null> }>();

async function read(orgs: string[], year: number): Promise<PlacementFigures | null> {
  const db = createAdminClient() as unknown as { schema: (s: string) => { rpc: (fn: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> } };
  const out: PlacementFigures = { year, graduating: 0, placed: 0, higher: 0, entrepreneurs: 0, exams: 0, placedUnverified: 0, higherUnverified: 0, leftExcluded: 0, notCompleted: 0, programmes: [] };
  for (const org of orgs.slice(0, 3)) {
    const [{ data: n, error: e1 }, { data: a, error: e2 }] = await Promise.all([
      db.schema("plc").rpc("link_nirf_counts", { p_org: org, p_year: year }),
      db.schema("plc").rpc("naac_52", { p_org: org, p_year: year }),
    ]);
    if (e1 || e2) return null;
    for (const r of (n ?? []) as Nirf[]) {
      out.graduating += Number(r.graduating) || 0; out.placed += Number(r.placed) || 0; out.higher += Number(r.higher_studies) || 0; out.entrepreneurs += Number(r.entrepreneurs) || 0;
      out.placedUnverified += Number(r.placed_unverified) || 0; out.higherUnverified += Number(r.higher_unverified) || 0; out.leftExcluded += Number(r.left_excluded) || 0; out.notCompleted += Number(r.not_completed) || 0;
      out.programmes.push({ programme: r.programme, graduating: Number(r.graduating) || 0, placed: Number(r.placed) || 0, higher: Number(r.higher_studies) || 0, median: r.median_salary == null ? null : Number(r.median_salary) });
    }
    out.exams += Number((a as Naac | null)?.exam_count) || 0;
  }
  return out;
}

export function placementFigures(orgs: string[], year: number): Promise<PlacementFigures | null> {
  const key = `${orgs.join(",")}:${year}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.value;
  const value = read(orgs, year).catch(() => null);
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value as string);
  return value;
}

const inr = (n: number) => (n >= 100000 ? `₹${(n / 100000).toFixed(1)} lakh` : `₹${Math.round(n).toLocaleString("en-IN")}`);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");

/** The text the accreditation tables show for the placement rows. */
export function placementText(p: PlacementFigures) {
  const medians = p.programmes.filter((x) => x.median != null).map((x) => `${x.programme} ${inr(x.median as number)}`).join("; ");
  const waiting = p.placedUnverified + p.higherUnverified;
  return {
    source: `From Eternity Placement (graduating batch ${p.year}; verified outcomes only${waiting ? `, ${waiting} not yet verified` : ""}${p.leftExcluded ? `, ${p.leftExcluded} who left not counted` : ""}${p.notCompleted ? `, ${p.notCompleted} not yet completed (backlogs) not counted` : ""})`,
    placed: p.graduating ? `${p.placed} of ${p.graduating} (${pct(p.placed, p.graduating)})` : "No graduating students recorded",
    higher: p.graduating ? `${p.higher} of ${p.graduating} (${pct(p.higher, p.graduating)})` : "-",
    exams: String(p.exams),
    nirf: p.graduating ? `Placed ${p.placed}, higher studies ${p.higher} of ${p.graduating}; median salary ${medians || "not verified yet"}` : "No graduating students recorded",
  };
}
