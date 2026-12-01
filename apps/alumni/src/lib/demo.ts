// Demo logins of the demo organisation (a fictional college's alumni network made by scripts/demo-alumni.mjs).
// The browser only ever names a role key; the server maps it to the email, checks the account belongs to the demo
// organisation, and signs in with the ALUM_DEMO_PASSWORD secret. The database refuses any change to a demo login's
// password or email, stops demo logins changing billing, roles or the organisation, and rebuilds the demo every night.
export const DEMO_SUFFIX = "@alum-demo.example.test";
export type DemoRole = { key: string; label: string; note: string };
export const DEMO_ROLES: DemoRole[] = [
  { key: "owner", label: "Account owner", note: "Plan, billing, people with access, everything" },
  { key: "admin", label: "Office admin", note: "Runs the alumni office: records, verification, events, news" },
  { key: "finance", label: "Finance", note: "Campaigns, donations, 80G receipts, donor PAN" },
  { key: "chapter", label: "Chapter admin", note: "Members and events of their chapters only" },
  { key: "batch", label: "Batch admin", note: "Verifies and looks after their batch years" },
  { key: "moderator", label: "Moderator", note: "The moderation queue only" },
  { key: "viewer", label: "Viewer", note: "Reads reports, changes nothing" },
  { key: "alumnus", label: "An alumnus", note: "Directory, chapters, events, jobs and giving" },
  { key: "pending", label: "Pending alumnus", note: "Signed up, waiting for the office to verify them" },
];
export const demoEmail = (key: string): string | null => (DEMO_ROLES.some((r) => r.key === key) ? key + DEMO_SUFFIX : null);
// The section shows only where the secret is set, so a local or fresh deployment never shows dead buttons.
export const demoOn = (): boolean => !!process.env.ALUM_DEMO_PASSWORD;
