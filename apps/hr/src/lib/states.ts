// States and union territories of India (the same list the database accepts),
// organisation types, and the roles shown on the Roles page.
export const STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh",
  "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh",
  "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra",
  "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
  "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;

export const ORG_KINDS = [
  ["school", "School"], ["college", "College"], ["university", "University"],
  ["trust", "Trust or society"], ["business", "Business"], ["other", "Other"],
] as const;

export const ROLE_INFO: { code: string; label: string; what: string }[] = [
  { code: "owner", label: "Account owner", what: "Plan, billing and branding; adds HR Heads. Sees salary totals only, never individual salaries, unless also given a payroll role." },
  { code: "hr_head", label: "HR Head", what: "All of HR: records, policies, approvals, letters, reports; approves payroll." },
  { code: "hr_exec", label: "HR Executive", what: "Records, documents, onboarding, attendance fixes, leave and letters. No salary figures." },
  { code: "payroll", label: "Payroll Officer", what: "How salary is made, the monthly run, statutory files and tax declarations." },
  { code: "accounts", label: "Accounts", what: "Payroll register, totals, the bank file and challans." },
];
export const roleLabel = (code: string) => ROLE_INFO.find((r) => r.code === code)?.label ?? code;

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Paise to rupees for display, Indian digit grouping.
export const rupees = (paise: number | null | undefined) =>
  "₹" + (Number(paise ?? 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
