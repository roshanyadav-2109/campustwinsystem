// Statutory templates offered to a desk admin (package D). Timelines are defaults, never verified by us.
export const TEMPLATES: { key: string; name: string; blurb: string; confidential: boolean }[] = [
  { key: "ugc_sgrc", name: "Student grievance (UGC 2023)", blurb: "Student Grievance Redressal Committee, then appeal to the ombudsperson.", confidential: false },
  { key: "staff_grievance", name: "Staff grievance", blurb: "Staff Grievance Committee, then appeal to the head of the institution.", confidential: false },
  { key: "icc", name: "Sexual harassment (Internal Committee)", blurb: "POSH Act inquiry stages. Always confidential.", confidential: true },
  { key: "anti_ragging", name: "Anti-ragging", blurb: "Squad action, committee decision, report to the authorities. Confidential.", confidential: true },
  { key: "sc_st_cell", name: "SC/ST cell", blurb: "Cell review and decision. Confidential.", confidential: true },
  { key: "generic_committee", name: "Other committee", blurb: "Equal opportunity cell, women cell, re-evaluation committee and similar.", confidential: false },
];
export const KIND_LABEL: Record<string, string> = {
  sgrc: "Student grievance committee", staff_grievance: "Staff grievance committee", icc: "Internal Committee (POSH)", anti_ragging: "Anti-ragging committee",
  sc_st_cell: "SC/ST cell", generic: "Committee",
};
export const ROLE_LABEL: Record<string, string> = { chair: "Chair", member: "Member", secretary: "Secretary", external: "External member", ombudsperson: "Ombudsperson" };
export const ruleText = (days: number | null, kind: string) => (days == null ? "No deadline" : `${days} ${kind === "working" ? "working" : "calendar"} day${days === 1 ? "" : "s"}`);
