// Eligibility rules of a job: the typed list the office edits. The database (plc.eligibility_save) checks the same list and
// rejects any other key, so nothing else (and never gender) can be used to filter students. plc.eligible(job) evaluates them.

export type Rules = {
  min_cgpa?: number;              // 0 to 10, inclusive boundary (a student with exactly this CGPA is eligible)
  min_tenth?: number;             // percent
  min_twelfth?: number;           // percent
  min_diploma?: number;           // percent
  min_ug_pct?: number;            // graduation percent
  max_active_backlogs?: number;
  max_history_backlogs?: number;
  max_gap_months?: number;
  programmes?: string[];
  branches?: string[];
  batch_years?: number[];
  campuses?: string[];
  flags?: string[];               // office-defined yes/no flags the student must have (e.g. "Signed placement undertaking")
  twelfth_or_diploma?: boolean;   // the 12th minimum is met by either 12th or diploma
  apply_policy?: boolean;         // also apply the institution's placement policy (one offer, dream tiers)
};

export const RULE_KEYS = [
  "min_cgpa", "min_tenth", "min_twelfth", "min_diploma", "min_ug_pct", "max_active_backlogs", "max_history_backlogs", "max_gap_months",
  "programmes", "branches", "batch_years", "campuses", "flags", "twelfth_or_diploma", "apply_policy",
] as const;

// The words the student and office see for a failed rule (plc.eligible returns these codes).
export const RULE_LABEL: Record<string, string> = {
  min_cgpa: "CGPA below the minimum",
  min_tenth: "10th marks below the minimum",
  min_twelfth: "12th marks below the minimum",
  min_diploma: "Diploma marks below the minimum",
  min_ug_pct: "Graduation marks below the minimum",
  max_active_backlogs: "Too many active backlogs",
  max_history_backlogs: "Too many backlogs in history",
  max_gap_months: "Study gap longer than allowed",
  programmes: "Programme not in the list",
  branches: "Branch not in the list",
  batch_years: "Batch not in the list",
  campuses: "Campus not in the list",
  flags: "A required flag is missing",
  status: "Not an active student (opted out, debarred, graduated or left)",
  placed: "Already placed",
  blocked: "Blocked for this job by the office",
  policy: "Placement policy does not allow it",
  missing_marks: "Marks needed by this job are not on record",
};

const num = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};
const list = (v: FormDataEntryValue | null) =>
  typeof v === "string" ? [...new Set(v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean))].slice(0, 100) : [];

/** Builds the rules from the eligibility form. Empty fields are left out (no rule). */
export function rulesFromForm(f: FormData): Rules {
  const r: Rules = {};
  for (const k of ["min_cgpa", "min_tenth", "min_twelfth", "min_diploma", "min_ug_pct", "max_active_backlogs", "max_history_backlogs", "max_gap_months"] as const) {
    const n = num(f.get(k));
    if (n !== undefined) r[k] = n;
  }
  for (const k of ["programmes", "branches", "campuses"] as const) {
    const l = list(f.get(k));
    if (l.length) r[k] = l;
  }
  const flags = [...new Set(f.getAll("flags").map(String).flatMap((x) => x.split(",")).map((x) => x.trim()).filter((x) => /^[a-z0-9_]{1,40}$/.test(x)))];
  if (flags.length) r.flags = flags;
  const b = list(f.get("batch_years")).map(Number).filter((n) => Number.isInteger(n));
  if (b.length) r.batch_years = b;
  if (f.get("twelfth_or_diploma") === "on") r.twelfth_or_diploma = true;
  if (f.get("apply_policy") === "on") r.apply_policy = true;
  return r;
}

/** One line per rule, for job pages. */
export function describeRules(r: Rules): string[] {
  const out: string[] = [];
  if (r.min_cgpa != null) out.push(`CGPA at least ${r.min_cgpa}`);
  if (r.min_tenth != null) out.push(`10th at least ${r.min_tenth}%`);
  if (r.min_twelfth != null) out.push(`12th at least ${r.min_twelfth}%${r.twelfth_or_diploma ? " (or diploma)" : ""}`);
  if (r.min_diploma != null) out.push(`Diploma at least ${r.min_diploma}%`);
  if (r.min_ug_pct != null) out.push(`Graduation at least ${r.min_ug_pct}%`);
  if (r.max_active_backlogs != null) out.push(r.max_active_backlogs === 0 ? "No active backlogs" : `At most ${r.max_active_backlogs} active backlogs`);
  if (r.max_history_backlogs != null) out.push(`At most ${r.max_history_backlogs} backlogs in history`);
  if (r.max_gap_months != null) out.push(`Study gap at most ${r.max_gap_months} months`);
  if (r.programmes?.length) out.push(`Programmes: ${r.programmes.join(", ")}`);
  if (r.branches?.length) out.push(`Branches: ${r.branches.join(", ")}`);
  if (r.batch_years?.length) out.push(`Batches: ${r.batch_years.join(", ")}`);
  if (r.campuses?.length) out.push(`Campuses: ${r.campuses.join(", ")}`);
  if (r.flags?.length) out.push(`Must have: ${r.flags.join(", ")}`);
  if (r.apply_policy) out.push("Placement policy applies");
  return out.length ? out : ["Open to every active student"];
}
