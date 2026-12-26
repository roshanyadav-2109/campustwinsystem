// Desk roles (package A). The database is the judge (desk.has_role); this is only the wording.
// Only an organisation's support staff have roles. Students, parents, staff and outsiders who raise requests never sign in to Desk.
export const ROLE_INFO: { code: string; label: string; what: string }[] = [
  { code: "owner", label: "Account owner", what: "Plan, billing and who has access. Adds desk admins. Cannot be removed." },
  { code: "desk_admin", label: "Desk admin", what: "Does all the setup and adds people. Sees all ordinary requests." },
  { code: "team_lead", label: "Team lead", what: "Looks after the work of their teams, moves requests between people, sees reports." },
  { code: "agent", label: "Staff", what: "Answers and resolves requests for their teams." },
  { code: "committee_member", label: "Committee member", what: "Sees only the cases of their committee. Writes decisions and notes." },
  { code: "ombudsperson", label: "Ombudsperson", what: "Sees only appealed cases. Writes the appeal decision and reasons." },
  { code: "viewer", label: "Viewer", what: "Reads reports and ordinary requests. Cannot reply or change anything." },
];
export const ROLE_NAME: Record<string, string> = Object.fromEntries(ROLE_INFO.map((r) => [r.code, r.label]));
export const roleLabel = (code: string) => ROLE_NAME[code] ?? code;
export const ORG_KINDS: [string, string][] = [["school", "School"], ["college", "College"], ["university", "University"], ["trust", "Trust or society"], ["business", "Business"], ["other", "Other"]];
