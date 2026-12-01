// Demo logins of the demo organisation (a fictional engineering college's placement cell made by scripts/demo-placement.mjs).
// The browser only ever names a role key; the server maps it to the email, checks the account belongs to the demo
// organisation, and signs in with the PLC_DEMO_PASSWORD secret. The database refuses any change to a demo login's
// password or email, stops demo logins changing billing, roles or the organisation, and rebuilds the demo every night.
export const DEMO_SUFFIX = "@plc-demo.example.test";
export type DemoRole = { key: string; label: string; note: string };
export const DEMO_ROLES: DemoRole[] = [
  { key: "owner", label: "Account owner", note: "Plan, billing, people with access, everything" },
  { key: "head", label: "TPO head", note: "Runs the placement cell: policy, overrides, every drive" },
  { key: "coordinator", label: "Placement coordinator", note: "Students, companies, drives and offers" },
  { key: "faculty", label: "Faculty coordinator", note: "Students of one department: verifies their data" },
  { key: "viewer", label: "Viewer", note: "Reads reports, changes nothing" },
  { key: "student", label: "A student (eligible)", note: "Profile, resume, drives to apply for" },
  { key: "placed", label: "A placed student", note: "Has accepted an offer" },
  { key: "recruiter", label: "A recruiter", note: "A company's HR: their drives and consenting applicants" },
  { key: "pending", label: "A recruiter (invited)", note: "Invited by the office, not yet accepted" },
];
export const demoEmail = (key: string): string | null => (DEMO_ROLES.some((r) => r.key === key) ? key + DEMO_SUFFIX : null);
// The section shows only where the secret is set, so a local or fresh deployment never shows dead buttons.
export const demoOn = (): boolean => !!process.env.PLC_DEMO_PASSWORD;
