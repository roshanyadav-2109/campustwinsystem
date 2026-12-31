// Console roles (1001), safe for client components. The permission list itself lives in the database (console.role_perm);
// these are only names and the order they are shown in.
export const ROLES = [
  { code: "owner", label: "Owner" },
  { code: "admin", label: "Admin" },
  { code: "sales", label: "Sales" },
  { code: "csm", label: "Customer success" },
  { code: "onboarding", label: "Onboarding" },
  { code: "billing", label: "Billing" },
  { code: "support", label: "Support" },
  { code: "readonly", label: "Read-only" },
] as const;
export const ROLE_LABEL: Record<string, string> = Object.fromEntries(ROLES.map((r) => [r.code, r.label]));
export const roleNames = (codes: string[]) => codes.map((c) => ROLE_LABEL[c] ?? c).join(", ");

/** The permission matrix as people read it: one row per console section; each cell is worked out from a role's permissions. */
export const MATRIX: { section: string; cell: (p: Set<string>) => string }[] = [
  { section: "Dashboard", cell: (p) => (p.has("dashboard") ? "View" : "") },
  { section: "Institutions: list", cell: (p) => (p.has("inst.all") ? "All" : p.has("inst.assigned") ? "Assigned" : p.has("inst.list") ? "Names and status" : "") },
  { section: "Institutions: data inside", cell: (p) => (p.has("inst.all") ? "All" : p.has("inst.assigned") ? "Assigned (logged)" : "") },
  { section: "Institutions: create, suspend, change", cell: (p) => (p.has("inst.manage") ? "Yes" : p.has("inst.setup") ? "Set-up of assigned" : p.has("inst.assigned") ? "With the institution's permission" : "") },
  { section: "Features: on and off", cell: (p) => (p.has("features.manage") ? (p.has("inst.all") ? "Change" : "Change, assigned") : p.has("features.view") ? "View, assigned" : "") },
  { section: "Plans", cell: (p) => (p.has("billing.manage") ? "Change" : p.has("billing.view") ? "View" : "") },
  { section: "Accounts and plan requests", cell: (p) => (p.has("accounts") ? "Change" : "") },
  { section: "Product links", cell: (p) => (p.has("links.manage") ? "Change" : p.has("links.view") ? "View" : "") },
  { section: "Tickets", cell: (p) => (p.has("tickets.all") ? "All" : p.has("tickets.assigned") ? "Assigned" : "") },
  { section: "Closures", cell: (p) => (p.has("closures") ? "Yes" : "") },
  { section: "Health", cell: (p) => (p.has("health") ? "View" : "") },
  { section: "Sales: leads and quotes", cell: (p) => (p.has("sales.all") ? "All" : p.has("sales.own") ? "Own" : "") },
  { section: "Sales: rate card", cell: (p) => (p.has("sales.card") ? "Change" : p.has("sales.all") || p.has("sales.own") ? "View" : "") },
  { section: "Sales: discount approvals", cell: (p) => (p.has("sales.approve") ? "Yes" : "") },
  { section: "Sales: audit", cell: (p) => (p.has("sales.audit") ? "View" : "") },
  { section: "Billing: invoices and payments", cell: (p) => (p.has("money.manage") ? "Change" : p.has("money.view") ? "View" : "") },
  { section: "Go-live and latest cheque date", cell: (p) => (p.has("golive") ? "Yes" : "") },
  { section: "Onboarding tracker", cell: (p) => (p.has("onboard.manage") ? (p.has("inst.all") ? "All, change" : "Assigned and unclaimed, change") : p.has("onboard.view") ? "Assigned, blockers only" : "") },
  { section: "Customer health", cell: (p) => (p.has("cust.health") ? (p.has("inst.all") ? "All" : "Assigned") : "") },
  { section: "Owner dashboard", cell: (p) => (p.has("owner.dash") ? "View" : "") },
  { section: "Team", cell: (p) => (p.has("team.owners") ? "Everyone" : p.has("team.manage") ? "Everyone but Owners" : "") },
  { section: "Activity log", cell: (p) => (p.has("activity") ? "View" : "") },
  { section: "Allowed email domains", cell: (p) => (p.has("settings") ? "Change" : "") },
];
