// Report shapes returned by plc.report_placement and friends (package D). Labels for the NIRF / NAAC tables are editable per
// institution (plc.report_config.labels); these are the defaults.

export type Group = { k: string; n: number; placed: number; higher: number; opted: number; entre: number; med: number | null; mean: number | null; mx: number | null; mn: number | null; salaries: number; pct: number | null };
export type Placement = {
  batch: number | null;
  config: { subtract_higher_studies: boolean; exclude_opted_out: boolean; max_offers: number };
  total: Group | null;
  by_programme: Group[]; by_branch: Group[]; by_campus: Group[];
  by_tier: { k: string | null; n: number }[];
  status: Record<string, number>;
  one_offer_exceptions: { id: number; name: string; roll: string; accepted: number }[];
  one_offer_exception_count: number;
  offers: { issued: number; accepted: number; joined: number; reneged: number; declined: number; pending: number; ppo: number; internships: number; unverified_accepted: number };
  companies: { company: string; offers: number; hires: number; joined: number; median_ctc: number | null }[];
  funnel: { students: number; registered: number; shortlisted: number; offered: number; placed: number } | null;
};
export type NirfRow = { programme: string; graduating: number; placed: number; higher_studies: number; entrepreneurs: number; median_salary: number | null; salaries_counted: number; placement_pct: number | null };

export const LABELS: Record<string, string> = {
  nirf_title: "Graduation Outcomes (supporting data)",
  nirf_graduating: "No. of students graduating in the year",
  nirf_placed: "No. of students placed",
  nirf_higher: "No. of students selected for higher studies",
  nirf_median: "Median salary of placed graduates (Rs)",
  naac_521: "5.2.1 Students placed",
  naac_522: "5.2.2 Students progressing to higher education",
  naac_523: "5.2.3 Students qualifying in state / national / international examinations",
};
export const label = (labels: Record<string, string> | null | undefined, k: string) => (labels && labels[k]) || LABELS[k] || k;

// Graduating batches to offer in the year picker.
export const batchYears = (now = new Date()) => { const y = now.getFullYear(); return [y + 2, y + 1, y, y - 1, y - 2, y - 3, y - 4]; };
