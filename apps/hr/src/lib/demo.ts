// Demo logins of the demo school (a fictional organisation made by scripts/demo-hr.mjs).
// The browser only ever names a role key; the server maps it to the email, checks the
// account belongs to the demo organisation, and signs in with the HR_DEMO_PASSWORD secret.
// The database refuses any change to a demo login's password or email, and stops demo logins
// changing billing, roles or the organisation itself; it also rebuilds the demo every night.

export const DEMO_SUFFIX = "@hr-demo.example.test";

export type DemoRole = { key: string; label: string; note: string };

export const DEMO_ROLES: DemoRole[] = [
  { key: "owner", label: "Account owner", note: "Plan, people with access and salary totals" },
  { key: "hrhead", label: "HR Head", note: "All HR, approvals and the payroll checker" },
  { key: "hrexec", label: "HR Executive", note: "Records, letters and leave, no salary figures" },
  { key: "payroll", label: "Payroll officer", note: "Salary structures, monthly run, statutory files" },
  { key: "accounts", label: "Accounts", note: "Payroll register, bank file and payment" },
  { key: "manager", label: "Department head", note: "Team approvals, interviews and reviews" },
  { key: "teacher", label: "Employee (teacher)", note: "Attendance, leave, payslips and own file" },
];

export const demoEmail = (key: string): string | null => (DEMO_ROLES.some((r) => r.key === key) ? key + DEMO_SUFFIX : null);

// The section shows only where the secret is set, so a local or fresh deployment never shows dead buttons.
export const demoOn = (): boolean => !!process.env.HR_DEMO_PASSWORD;
