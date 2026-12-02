// Labels and shapes for student records (package B). No server code here: safe to import from client components.

export const STATUS_LABEL: Record<string, string> = {
  active: "Active", placed: "Placed", opted_out: "Opted out", debarred: "Debarred", graduated: "Graduated", left: "Left the institution",
};
export const STATUS_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = {
  active: "ok", placed: "ok", opted_out: "off", debarred: "bad", graduated: "off", left: "off",
};
export const VERIFIED_LABEL: Record<string, string> = {
  institution_record: "Institution record", office: "Placement office", faculty: "Faculty coordinator",
};

// Fields of the verified record, in the order screens show them.
export const FIELD_LABEL: Record<string, string> = {
  roll_number: "Roll number", full_name: "Name", email: "Email", phone: "Phone", dob: "Date of birth", gender: "Gender",
  campus: "Campus", department: "Department", programme: "Programme", branch: "Branch", batch_year: "Batch (passing year)",
  tenth_pct: "10th %", twelfth_pct: "12th %", diploma_pct: "Diploma %", ug_pct: "Graduation %", cgpa: "CGPA",
  active_backlogs: "Active backlogs", history_backlogs: "Backlog history", gap_months: "Gap (months)",
};

// What a student may ask to correct (plc.request_change); marks need a proof document.
export const REQUESTABLE = ["full_name", "dob", "gender", "tenth_pct", "twelfth_pct", "diploma_pct", "ug_pct", "cgpa", "active_backlogs", "history_backlogs", "gap_months", "branch", "phone"] as const;
export const NEEDS_PROOF = new Set(["tenth_pct", "twelfth_pct", "diploma_pct", "ug_pct", "cgpa", "active_backlogs", "history_backlogs", "dob"]);

export const DOC_KIND_LABEL: Record<string, string> = {
  marksheet_10: "Class 10 marksheet", marksheet_12: "Class 12 marksheet", diploma: "Diploma marksheet", semester_marksheet: "Semester marksheet",
  degree: "Degree certificate", certificate: "Certificate", id_proof: "ID proof", other: "Other",
};
export const DOC_STATUS_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { pending: "warn", verified: "ok", rejected: "bad" };

export const GENDERS = ["female", "male", "other", "undisclosed"] as const;

export type StudentRow = {
  id: number; roll_number: string; full_name: string; email: string | null; phone: string | null; dob: string | null; gender: string | null;
  campus: string | null; department: string | null; programme: string | null; branch: string | null; batch_year: number | null;
  tenth_pct: number | null; twelfth_pct: number | null; diploma_pct: number | null; ug_pct: number | null; cgpa: number | null;
  active_backlogs: number; history_backlogs: number; gap_months: number; status: string; status_reason: string | null;
  verified_via: string | null; verified_at: string | null; user_id?: string | null; linked_at: string | null; created_at: string;
};

export function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  return String(v);
}

// Profile completeness for the student dashboard: what is still missing, in plain words.
export function missingItems(p: { profile?: Record<string, unknown> | null; documents?: unknown[]; resumes?: number; student?: Record<string, unknown> | null }): string[] {
  const out: string[] = [];
  const s = p.student ?? {};
  if (s.cgpa === null || s.cgpa === undefined) out.push("CGPA is not on your record yet (the placement office adds it)");
  if (!p.profile?.headline) out.push("Add a one-line headline");
  if (!(p.profile?.skills as string[] | undefined)?.length) out.push("List your skills");
  if (!p.profile?.linkedin) out.push("Add your LinkedIn link");
  if (!p.documents?.length) out.push("Upload your marksheets");
  if (!p.resumes) out.push("Build or upload a resume");
  return out;
}
