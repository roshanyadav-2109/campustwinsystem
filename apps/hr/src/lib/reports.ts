// What each report asks for. The database (hr.report) checks the role and cleans every filter again;
// this only decides which boxes the page shows and how a column is written. Safe for server and browser.

export type Field = {
  name: string;
  label: string;
  type: "date" | "month" | "number" | "select" | "check";
  options?: [string, string][];
  // select lists filled from the organisation's own lists
  from?: "departments" | "locations" | "categories" | "types" | "leave_types";
  hint?: string;
};

const CATEGORIES: [string, string][] = [["teaching", "Teaching"], ["non_teaching", "Non-teaching"], ["admin", "Admin"], ["support", "Support"]];
const TYPES: [string, string][] = [["permanent", "Permanent"], ["probation", "On probation"], ["contract", "Contract"], ["intern", "Intern"], ["part_time", "Part time"], ["daily_wage", "Daily wage"], ["guest", "Guest"], ["visiting", "Visiting"]];
export const LISTS = { categories: CATEGORIES, types: TYPES };

const COMMON: Field[] = [
  { name: "department", label: "Department", type: "select", from: "departments" },
  { name: "location", label: "Location", type: "select", from: "locations" },
  { name: "category", label: "Category", type: "select", from: "categories" },
  { name: "type", label: "Employment type", type: "select", from: "types" },
];

const MONTHS: [string, string][] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m, i) => [String(i + 1), m]);

export const REPORT_FIELDS: Record<string, Field[]> = {
  headcount: [
    { name: "as_on", label: "As on", type: "date" },
    { name: "group_by", label: "Group by", type: "select", options: [["department", "Department"], ["location", "Location"], ["category", "Category"], ["type", "Employment type"], ["post_type", "Post type"], ["designation", "Designation"], ["gender", "Gender"]] },
    ...COMMON,
  ],
  joiners_leavers: [{ name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" }, ...COMMON],
  attrition: [{ name: "months", label: "Months", type: "number", hint: "1 to 24" }, ...COMMON],
  probation_due: [{ name: "days", label: "Due within (days)", type: "number" }, ...COMMON],
  birthdays: [
    { name: "bmonth", label: "Month", type: "select", options: MONTHS },
    { name: "kind", label: "Show", type: "select", options: [["both", "Both"], ["birthday", "Birthdays"], ["anniversary", "Work anniversaries"]] },
    ...COMMON,
  ],
  expiring_docs: [
    { name: "days", label: "Expiring within (days)", type: "number" },
    { name: "include_expired", label: "Already expired", type: "select", options: [["1", "Include"], ["0", "Leave out"]] },
    ...COMMON,
  ],
  faculty_qualifications: COMMON,
  leave_usage: [{ name: "year", label: "Year", type: "number" }, { name: "leave_type", label: "Leave type", type: "select", from: "leave_types" }, ...COMMON],
  attendance: [{ name: "month", label: "Month", type: "month" }, { name: "issues_only", label: "Only people with late days or loss of pay", type: "check" }, ...COMMON],
  attendance_trend: [{ name: "months", label: "Months", type: "number", hint: "1 to 12" }, ...COMMON],
  payroll_cost: [
    { name: "from_month", label: "From month", type: "month" },
    { name: "to_month", label: "To month", type: "month" },
    { name: "group_by", label: "Group by", type: "select", options: [["none", "No grouping"], ["department", "Department"], ["location", "Location"], ["category", "Category"], ["type", "Employment type"]] },
  ],
  statutory: [{ name: "from_month", label: "From month", type: "month" }, { name: "to_month", label: "To month", type: "month" }],
};

export const REPORT_KEYS = Object.keys(REPORT_FIELDS);

// Only the boxes a report knows, only when filled in.
export function argsFrom(key: string, get: (name: string) => string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of REPORT_FIELDS[key] ?? []) {
    const v = (get(f.name) ?? "").trim();
    if (!v) continue;
    out[f.name] = f.type === "check" ? (v === "1" || v === "on" ? "1" : "") : v;
    if (!out[f.name]) delete out[f.name];
  }
  return out;
}

export type Column = { label: string; kind: "text" | "int" | "num" | "money" | "pct" | "date" };

export function cell(value: unknown, kind: Column["kind"]): string {
  if (value === null || value === undefined || value === "") return "";
  if (kind === "money") return Number(value).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  if (kind === "pct") return `${Number(value).toFixed(1)}%`;
  if (kind === "num") { const n = Number(value); return Number.isInteger(n) ? String(n) : n.toFixed(1); }
  if (kind === "int") return String(Number(value));
  if (kind === "date") return new Date(`${String(value).slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return String(value);
}
