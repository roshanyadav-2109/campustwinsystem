// Demo logins of the demo organisation (a fictional college made by scripts/demo-desk.mjs).
// The browser only ever names a role key; the server maps it to the email, checks the account belongs to the demo
// organisation, and signs in with the DESK_DEMO_PASSWORD secret. The database refuses any change to a demo login's
// password or email, stops demo logins changing billing, roles or the organisation, and rebuilds the demo every night.
// Requesters (students, parents, staff) never sign in to Desk, so "A requester" is not a login: it opens the public
// request form and a sample tracking page of the demo organisation.
export const DEMO_SUFFIX = "@desk-demo.example.test";
export type DemoRole = { key: string; label: string; note: string };
export const DEMO_ROLES: DemoRole[] = [
  { key: "owner", label: "Account owner", note: "Plan, people with access, everything" },
  { key: "admin", label: "Desk admin", note: "Request types, forms, teams, SLA, templates" },
  { key: "lead", label: "Team lead", note: "The queue of their teams, reassigning, escalations" },
  { key: "agent", label: "Agent", note: "Answers and resolves requests for a team" },
  { key: "committee", label: "Committee member", note: "Sees and decides only their committee's cases" },
  { key: "ombudsperson", label: "Ombudsperson", note: "Sees and decides only appealed cases" },
  { key: "viewer", label: "Viewer", note: "Reads requests and reports, changes nothing" },
];
export const demoEmail = (key: string): string | null => (DEMO_ROLES.some((r) => r.key === key) ? key + DEMO_SUFFIX : null);
// The section shows only where the secret is set, so a local or fresh deployment never shows dead buttons.
export const demoOn = (): boolean => !!process.env.DESK_DEMO_PASSWORD;
