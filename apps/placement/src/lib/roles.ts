// Placement office roles (package A). The database is the judge (plc.has_role); this is only the wording.
// Students and recruiters are not roles: they come from their own student record (B) and recruiter login (E).
export const ROLE_INFO: { code: string; label: string; what: string; scoped?: "coordinator" | "faculty" }[] = [
  { code: "owner", label: "Account owner", what: "Plan, billing and who has access. Makes TPO heads. Cannot be removed." },
  { code: "tpo_head", label: "TPO head", what: "Runs the placement cell: settings, team, policy, overrides, every student, company and drive." },
  { code: "coordinator", label: "Placement coordinator", what: "Students, companies, jobs, drives and offers. Can be limited to some programmes, campuses or companies.", scoped: "coordinator" },
  { code: "faculty_coordinator", label: "Faculty coordinator", what: "Sees the students of their departments or programmes and verifies their data. Cannot change companies or drives.", scoped: "faculty" },
  { code: "viewer", label: "Viewer", what: "Reads reports. Cannot change anything." },
];
export const ROLE_NAME: Record<string, string> = Object.fromEntries(ROLE_INFO.map((r) => [r.code, r.label]));
export const roleLabel = (code: string) => ROLE_NAME[code] ?? code;
// Placement is for colleges and universities only.
export const ORG_KINDS: [string, string][] = [["college", "College"], ["university", "University"]];
