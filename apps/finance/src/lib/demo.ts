// Demo logins of the demo organisation (a fictional education trust made by scripts/demo-fin.mjs).
// The browser only ever names a role key; the server maps it to the email, checks the account belongs to the demo
// organisation, and signs in with the FIN_DEMO_PASSWORD secret. The database refuses any change to a demo login's
// password or email, stops demo logins changing billing, roles, approval rules or the organisation, and rebuilds the
// demo every night.
export const DEMO_SUFFIX = "@fin-demo.example.test";
export type DemoRole = { key: string; label: string; note: string };
export const DEMO_ROLES: DemoRole[] = [
  { key: "owner", label: "Account owner", note: "Plan, people with access, approval rules" },
  { key: "head", label: "Finance Head", note: "All finance, approvals, period locks and year close" },
  { key: "accountant", label: "Accountant", note: "Vouchers, parties, accounts and reports" },
  { key: "cashier", label: "Cashier", note: "Receipts at the counter and the day close" },
  { key: "approver", label: "Approver", note: "Decides payments and refunds waiting for a second person" },
  { key: "auditor", label: "Auditor", note: "Reads everything, including the audit trail" },
  { key: "viewer", label: "Viewer", note: "Reads accounts and reports" },
];
export const demoEmail = (key: string): string | null => (DEMO_ROLES.some((r) => r.key === key) ? key + DEMO_SUFFIX : null);
// The section shows only where the secret is set, so a local or fresh deployment never shows dead buttons.
export const demoOn = (): boolean => !!process.env.FIN_DEMO_PASSWORD;
