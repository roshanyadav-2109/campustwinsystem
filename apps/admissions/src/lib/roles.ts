// Admissions office roles (package A). The database is the judge (adm.has_role); this is only the wording. Every role is held by a
// POSITION account on the institution's official email domain (admissions@, counsellor1@, verification@): the database refuses others.
// Applicants are not roles: they use the public portal with a one-time code and never get an Eternity login.
export const ROLE_INFO: { code: string; label: string; what: string; scoped?: boolean }[] = [
  { code: "owner", label: "Account owner", what: "Plan, billing and who has access. Makes admissions heads. Cannot be removed." },
  { code: "adm_head", label: "Admissions head", what: "Runs admissions: settings, programmes, sources, assignment rules, every enquiry and application, reports." },
  { code: "counsellor", label: "Counsellor", what: "Adds enquiries, works the follow-up queue, logs calls and visits, moves stages. Can be limited to some programmes or campuses.", scoped: true },
  { code: "verifier", label: "Document verifier", what: "Checks applications and documents. Cannot change enquiries. Can be limited to some programmes or campuses.", scoped: true },
  { code: "viewer", label: "Viewer", what: "Reads enquiries and reports. Cannot change anything." },
];
export const ROLE_NAME: Record<string, string> = { ...Object.fromEntries(ROLE_INFO.map((r) => [r.code, r.label])), head: "Admissions head" };
export const roleLabel = (code: string) => ROLE_NAME[code] ?? code;
// Admissions works for schools, colleges and universities (schools since 1057). In a school a "programme" is a class.
export const ORG_KINDS: [string, string][] = [["school", "School"], ["college", "College"], ["university", "University"]];
/** "Programme" or, in a school, "Class" (and plurals). */
export const progWord = (kind: string | null | undefined, plural = false) => (kind === "school" ? (plural ? "Classes" : "Class") : plural ? "Programmes" : "Programme");
