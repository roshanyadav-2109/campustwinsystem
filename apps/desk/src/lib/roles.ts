// Desk roles (package A). The database is the judge (desk.has_role); this is only the wording.
// Only an organisation's support staff have roles. Students, parents, staff and outsiders who raise requests never sign in to Desk.
export const ROLE_INFO: { code: string; label: string; what: string }[] = [
  { code: "owner", label: "Account owner", what: "Plan, billing and who has access. Makes desk admins. Cannot be removed." },
  { code: "desk_admin", label: "Desk admin", what: "Sets up request types, forms, SLA, templates and committees. Gives the other roles. Sees all ordinary requests." },
  { code: "team_lead", label: "Team lead", what: "Runs the queue of their teams: reassigns, handles escalations, team reports." },
  { code: "agent", label: "Agent", what: "Answers and resolves requests for their teams. Internal notes, canned replies." },
  { code: "committee_member", label: "Committee member", what: "Sees only the cases of their committee. Records decisions and committee notes." },
  { code: "ombudsperson", label: "Ombudsperson", what: "Sees only appealed cases. Records the appeal decision and reasons." },
  { code: "viewer", label: "Viewer", what: "Reads reports and ordinary requests. Cannot reply or change anything." },
];
export const ROLE_NAME: Record<string, string> = Object.fromEntries(ROLE_INFO.map((r) => [r.code, r.label]));
export const roleLabel = (code: string) => ROLE_NAME[code] ?? code;
export const ORG_KINDS: [string, string][] = [["school", "School"], ["college", "College"], ["university", "University"], ["trust", "Trust or society"], ["business", "Business"], ["other", "Other"]];
