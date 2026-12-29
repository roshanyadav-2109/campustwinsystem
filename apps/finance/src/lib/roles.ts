// Finance roles (package A). The database is the judge (fin.has_role); this is only the wording.
export const ROLE_INFO: { code: string; label: string; what: string }[] = [
  { code: "owner", label: "Account owner", what: "Plan, billing and who has access. Sets the approval rules. Cannot be removed." },
  { code: "finance_head", label: "Finance Head", what: "All finance work. Approves, locks periods, closes the year, gives the other roles." },
  { code: "accountant", label: "Accountant", what: "Creates and posts entries that do not need approval, keeps accounts and parties, runs reports." },
  { code: "cashier", label: "Cashier", what: "Takes fee and other receipts at a counter and closes the day. Sees only their own counter." },
  { code: "approver", label: "Approver", what: "Approves payments, refunds, fees removed and other items that need a second person. Never their own." },
  { code: "auditor", label: "Auditor", what: "Reads everything, including the audit trail. Changes nothing." },
  { code: "viewer", label: "Viewer", what: "Reads accounts and reports. Changes nothing." },
];
export const ROLE_NAME: Record<string, string> = Object.fromEntries(ROLE_INFO.map((r) => [r.code, r.label]));
export const roleLabel = (code: string) => ROLE_NAME[code] ?? code;
export const ORG_KINDS: [string, string][] = [["school", "School"], ["college", "College"], ["university", "University"], ["trust", "Trust or society"], ["business", "Business"], ["other", "Other"]];
export const SIGNUP_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh",
  "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

// A cashier who holds no other role: sees the fee counter only (their own receipts), not the books.
export const isCashierOnly = (c: { hasAny: (r: string[]) => boolean }) => c.hasAny(["cashier"]) && !c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor"]);
