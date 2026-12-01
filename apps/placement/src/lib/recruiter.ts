// Package E: recruiter portal labels and the field list the institution may open to recruiters (the database keeps the same list
// in plc._rec_allowed_fields; DOB, gender, ID numbers and contact details are never in it).
export const RECRUITER_FIELDS: [string, string][] = [
  ["full_name", "Name"], ["roll_number", "Roll number"], ["programme", "Programme"], ["branch", "Branch"], ["department", "Department"],
  ["campus", "Campus"], ["batch_year", "Batch"], ["cgpa", "CGPA"], ["tenth_pct", "10th %"], ["twelfth_pct", "12th %"], ["diploma_pct", "Diploma %"],
  ["ug_pct", "Graduation %"], ["active_backlogs", "Active backlogs"], ["history_backlogs", "Backlog history"], ["skills", "Skills"],
  ["headline", "Headline"], ["links", "LinkedIn, GitHub, portfolio"], ["resume", "Resume"],
];
export const FIELD_LABEL: Record<string, string> = Object.fromEntries(RECRUITER_FIELDS);
export const RECRUITER_ROLE: Record<string, string> = { company_admin: "Company admin", member: "Member" };
export const INVITE_STATUS: Record<string, string> = { pending: "Waiting", accepted: "Accepted", revoked: "Withdrawn", expired: "Expired" };

export type Applicant = {
  application_id: number; job_id: number; job: string; status: string; applied_at: string; current_round: number | null;
  full_name?: string; roll_number?: string; programme?: string; branch?: string; department?: string; campus?: string; batch_year?: number;
  cgpa?: number; tenth_pct?: number; twelfth_pct?: number; diploma_pct?: number; ug_pct?: number; active_backlogs?: number; history_backlogs?: number;
  skills?: string[]; headline?: string; links?: Record<string, string>; resume?: "built" | "file"; email?: string; phone?: string;
};

// One cell of an applicant as text (tables and the CSV export).
export function fieldText(a: Applicant, f: string): string {
  const v = (a as Record<string, unknown>)[f];
  if (v == null) return "";
  if (f === "skills" && Array.isArray(v)) return v.join(", ");
  if (f === "links" && typeof v === "object") return Object.values(v as Record<string, string>).join(" ");
  if (f === "resume") return v === "file" ? "PDF" : "Built";
  return String(v);
}
