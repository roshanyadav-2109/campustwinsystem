import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";
import { isCashierOnly } from "@/lib/roles";

// The whole menu of Finance in one place. The side menu picks an area; the tabs inside the area pick the page (the first six a
// person can open, the rest under "More"); set-up pages are listed, grouped, on the Settings page only. A page stands in one
// place for one person. Every page checks the role again itself: `show` only hides what a person cannot open.
// `ed`: needs the fee edition of the books (colleges and universities, or CampusTwin campuses); asked only where it is shown.
export type NavPage = { href: string; label: string; show: (c: Ctx) => boolean; exact?: boolean; ed?: "higher_ed" | "campuses" };
type AreaDef = { id: string; label: string; icon: IconName; pages: NavPage[] };
export type SettingsGroup = { name: string; pages: NavPage[] };

const any = (...r: string[]) => (c: Ctx) => c.hasAny(r);
const head = any("owner", "finance_head");
const writer = any("owner", "finance_head", "accountant");
const all = any("owner", "finance_head", "accountant", "approver", "auditor", "viewer");
const inBooks = (f: (c: Ctx) => boolean) => (c: Ctx) => c.setUp && c.books && f(c);
const inFees = (f: (c: Ctx) => boolean) => (c: Ctx) => c.feesReady && f(c);
// receipts, payments, journal and the chart have always been listed for the working roles, not for a bare account owner
const books = inBooks(any("finance_head", "accountant", "approver", "auditor", "viewer"));
const read = inBooks(all);
const write = inBooks(writer);
const fees = inFees(all);
const counter = inFees(any("owner", "finance_head", "accountant", "cashier"));
const noBooks = (f: (c: Ctx) => boolean) => (c: Ctx) => !c.books && f(c);

const SCHOLARSHIPS: AreaDef = {
  id: "scholarships", label: "Scholarships", icon: "students", pages: [
    { href: "/scholarships", label: "Schemes", exact: true, show: fees },
    { href: "/scholarships/applications", label: "Applications", show: fees },
    { href: "/scholarships/payouts", label: "Payouts", show: fees },
    { href: "/scholarships/renewals", label: "Renewals", show: fees },
    { href: "/scholarships/government", label: "Government", show: fees },
    { href: "/scholarships/sponsors", label: "Sponsors", show: fees },
    { href: "/scholarships/portals", label: "Portal dates", show: fees },
    { href: "/scholarships/reports", label: "Scholarship reports", show: fees },
  ],
};
const ASSETS: AreaDef = {
  id: "assets", label: "Fixed assets", icon: "briefcase", pages: [
    { href: "/assets", label: "Asset register", exact: true, show: read },
    { href: "/assets/depreciation", label: "Depreciation", show: read },
    { href: "/assets/classes", label: "Classes and rates", show: read },
  ],
};
// opened from a tab of another area; its own tabs then stand under "Fees > Scholarships"
const SUB: Record<string, AreaDef> = { "/scholarships": SCHOLARSHIPS, "/assets": ASSETS };

const AREAS: AreaDef[] = [
  { id: "approvals", label: "Approvals", icon: "approve", pages: [
    { href: "/approvals", label: "Approvals", show: (c) => ((c.setUp && c.books) || c.feesReady) && c.hasAny(["approver", "finance_head", "accountant", "owner"]) },   // fee approvals need it without books too
    { href: "/fees/proofs", label: "Payment proofs", show: fees },
    { href: "/fees/concession-approvals", label: "Concession approvals", show: fees },
    { href: "/fees/own-dates", label: "Changed due dates", show: fees },
    { href: "/requests", label: "Requests", show: write },
  ] },
  { id: "fees", label: "Fees", icon: "fees", pages: [
    { href: "/fees", label: "Overview", exact: true, show: (c) => c.books && fees(c) },   // without books this page is Home
    { href: "/fees/collect", label: "Collect fees", show: counter },
    { href: "/fees/receipts", label: "Fee receipts", show: counter },
    { href: "/fees/payers", label: "Students", show: fees },
    { href: "/fees/defaulters", label: "Unpaid fees", show: fees },
    { href: "/fees/day-close", label: "Day close", show: counter },
    { href: "/fees/demands", label: "Fee billing", show: inFees(writer) },
    { href: "/fees/adjustments", label: "Refunds and waivers", show: fees },
    { href: "/fees/cheques", label: "Cheques received", show: inFees(writer) },
    { href: "/fees/reminders", label: "Fee reminders", show: fees },
    { href: "/fees/online", label: "Online payments", show: fees },
    { href: "/bank/links", label: "Payment links", show: noBooks(counter) },
    { href: "/fees/letters", label: "Fee letters", ed: "higher_ed", show: fees },
    { href: "/fees/clearance", label: "Clearance", ed: "higher_ed", show: fees },
    { href: "/scholarships", label: "Scholarships", show: (c) => c.books && fees(c) },
  ] },
  { ...SCHOLARSHIPS, pages: SCHOLARSHIPS.pages.map((p) => ({ ...p, show: noBooks(fees) })) },   // Finance Basic: a line of its own
  { id: "receipts", label: "Receipts", icon: "money-in", pages: [
    { href: "/receipts", label: "Receipts", show: books },
    { href: "/invoices", label: "Invoices", show: read },
    { href: "/bank/links", label: "Payment links", show: write },
  ] },
  { id: "payments", label: "Payments", icon: "money-out", pages: [
    { href: "/payments", label: "Payments", show: books },
    { href: "/bills", label: "Bills", show: read },
    { href: "/purchase-bills", label: "Purchase orders", show: all },   // Finance Basic has it too
    { href: "/bank/payments", label: "Bank payment files", show: write },
    { href: "/bank/vendors", label: "Vendor bank details", show: write },
  ] },
  { id: "bank", label: "Bank", icon: "institution", pages: [
    { href: "/bank", label: "Bank accounts", exact: true, show: write },
    { href: "/bank/import", label: "Import statement", show: write },
    { href: "/bank/match", label: "Match with bank", show: write },
    { href: "/bank/reconcile", label: "Reconciliation statement", show: write },
    { href: "/bank/cheques", label: "Print cheques", show: write },
    { href: "/pdc", label: "Post-dated cheques", show: read },
  ] },
  { id: "accounts", label: "Accounts", icon: "books", pages: [
    { href: "/journal", label: "Journal entries", show: books },
    { href: "/contra", label: "Contra", show: write },
    { href: "/notes", label: "Credit and debit notes", show: read },
    { href: "/accounts", label: "Chart of accounts", show: books },
    { href: "/parties", label: "Customers and vendors", show: books },
    { href: "/cost-centres", label: "Cost centres", show: read },
    { href: "/assets", label: "Fixed assets", show: read },
    { href: "/funds", label: "Funds", show: read },
    { href: "/recurring", label: "Repeating invoices and bills", show: read },
    { href: "/linked", label: "From other products", show: read },
    { href: "/memo", label: "Memo and optional vouchers", show: read },
    { href: "/interest", label: "Interest on overdue", show: read },
    { href: "/forex", label: "Foreign currency", show: read },
    { href: "/cost-categories", label: "Cost categories", show: read },
  ] },
  { id: "tax", label: "Tax", icon: "percent", pages: [
    { href: "/gst", label: "GST returns", exact: true, show: read },
    { href: "/gst/reconcile", label: "Match GSTR-2B", show: read },
    { href: "/tds", label: "TDS deducted", exact: true, show: read },
    { href: "/tds/challans", label: "TDS challans", show: read },
    { href: "/tds/return", label: "TDS return", show: read },
    { href: "/tds/certificates", label: "TDS statements", show: read },
    { href: "/tds/deduct", label: "Deduct TDS on an advance", show: read },
    { href: "/tds/receivable", label: "TDS receivable", show: read },
    { href: "/tds/party", label: "Vendor PAN", show: read },
    { href: "/gst/items", label: "HSN and SAC items", show: read },
  ] },
  { id: "reports", label: "Reports", icon: "overview", pages: [
    { href: "/reports", label: "Reports", show: books },
    { href: "/fees/reports", label: "Fee reports", show: fees },
    { href: "/budgets", label: "Budgets", show: read },
    { href: "/groups", label: "Trust groups", show: read },
    { href: "/audit", label: "Audit trail", show: any("owner", "finance_head", "auditor") },
  ] },
];

// Everything set up once or changed rarely: the Settings page lists these by group.
export const SETTINGS: SettingsGroup[] = [
  { name: "Institution", pages: [
    { href: "/settings/details", label: "Name and GST details", show: head },
    { href: "/settings/branding", label: "Name on screen", show: head },
    { href: "/settings/roles", label: "People and roles", show: (c) => head(c) || c.it },
    { href: "/settings/approvals", label: "Approval rules", show: head },
    { href: "/settings/admins", label: "Main admin", show: head },
    { href: "/settings/billing", label: "Plan and billing", show: head },
    { href: "/upgrade", label: "Accounting books", show: (c) => !c.books && head(c) },
  ] },
  { name: "Fees", pages: [
    { href: "/fees/years", label: "Fee years and instalments", show: inFees(writer) },
    { href: "/fees/structures", label: "Fee heads and structures", show: inFees(writer) },
    { href: "/fees/rules", label: "Concessions, fines and receipts", show: inFees(writer) },
    { href: "/fees/extras", label: "Transport and hostel fees", ed: "campuses", show: inFees(writer) },
    { href: "/fees/refund-policy", label: "Refund policy", ed: "higher_ed", show: fees },
    { href: "/fees/opening", label: "Opening dues", show: inFees(writer) },
  ] },
  { name: "Online payment", pages: [
    { href: "/fees/gateways", label: "Payment gateways", show: inFees(writer) },
    { href: "/fees/gateways/import", label: "Import past payments", show: inFees(writer) },
    { href: "/bank/links/setup", label: "Razorpay for payment links", show: (c) => (c.books ? c.setUp : c.feesReady) && head(c) },
    { href: "/gateway-changes", label: "Gateway changes", show: head },
  ] },
  { name: "Books and tax", pages: [
    { href: "/opening", label: "Opening balances", show: inBooks(head) },
    { href: "/year-close", label: "Lock months and close the year", show: inBooks(head) },
    { href: "/bank/rules", label: "Bank matching rules", show: write },
    { href: "/gst/settings", label: "GST settings", show: inBooks(head) },
    { href: "/tds/settings", label: "TDS settings", show: inBooks(head) },
  ] },
  { name: "Import and export", pages: [
    { href: "/import", label: "Import from Tally or Excel", show: write },
    { href: "/import/vouchers", label: "Import vouchers", show: write },
    // books: also the year file and all data; Finance Basic: fee receipts to Tally or Zoho Books (0947)
    { href: "/export", label: "Export", exact: true, show: (c) => inBooks(any("owner", "finance_head", "accountant", "auditor"))(c) || inFees(writer)(c) },
    { href: "/export/mapping", label: "Tally and Zoho names", show: inFees(writer) },
  ] },
  { name: "Other products", pages: [
    { href: "/settings/linked", label: "Linked products", show: head },
    { href: "/settings/campuses", label: "Campus links", show: (c) => head(c) || c.it },
    { href: "/settings/developer", label: "API keys and webhooks", show: (c) => head(c) || c.it },
  ] },
  { name: "IT", pages: [
    { href: "/it", label: "IT home", exact: true, show: (c) => c.it },
    { href: "/it/sign-in-help", label: "Sign-in help", show: (c) => c.it },
    { href: "/it/gateways", label: "Payment gateway setup", show: (c) => c.it },
    { href: "/it/issues", label: "Issues", show: (c) => c.it || c.isOwner },
    { href: "/it/tickets", label: "Tickets to Eternity", show: (c) => c.it || c.isOwner },
  ] },
  { name: "For you", pages: [
    { href: "/settings/currency", label: "Currency and number format", show: (c) => !c.itOnly },
    { href: "/devices", label: "My devices", show: () => true },
  ] },
];

// Two people with a short, flat menu and no tabs. The cashier: the counter only.
const CASHIER: (NavPage & { icon: IconName })[] = [
  { href: "/fees", label: "Home", icon: "home", exact: true, show: counter },
  { href: "/fees/collect", label: "Collect fees", icon: "money-in", show: counter },
  { href: "/fees/receipts", label: "My receipts", icon: "fees", show: counter },
  { href: "/fees/payers", label: "Students", icon: "students", show: counter },
  { href: "/fees/proofs", label: "Payment proofs", icon: "approve", show: counter },
  { href: "/fees/adjustments", label: "Refunds and waivers", icon: "money-out", show: counter },
  { href: "/fees/day-close", label: "Day close", icon: "clock", show: counter },
  { href: "/bank/links", label: "Payment links", icon: "wallet", show: (c) => (c.books ? c.setUp : c.feesReady) && c.isCashier },
];
// The IT coordinator with no Finance role (0973): settings and fixes, never data.
const IT_ONLY: (NavPage & { icon: IconName })[] = [
  { href: "/it", label: "IT home", icon: "overview", exact: true, show: (c) => c.it },
  { href: "/it/issues", label: "Issues", icon: "alert", show: (c) => c.it },
  { href: "/settings/roles", label: "People and roles", icon: "team", show: (c) => c.it },
  { href: "/it/sign-in-help", label: "Sign-in help", icon: "access", show: (c) => c.it },
  { href: "/it/gateways", label: "Payment gateway setup", icon: "fees", show: (c) => c.it },
  { href: "/settings/campuses", label: "Campus links", icon: "campuses", show: (c) => c.it },
  { href: "/settings/developer", label: "API keys and webhooks", icon: "settings", show: (c) => c.it },
  { href: "/it/tickets", label: "Tickets to Eternity", icon: "classes", show: (c) => c.it },
  { href: "/devices", label: "My devices", icon: "pulse", show: () => true },
];

// What the browser gets: plain data for one person. `tabs` holds every page of the area (one page: no tab row).
export type MenuTab = { href: string; label: string; exact?: boolean; ed?: true };
export type MenuArea = { id: string; label: string; icon: IconName; href: string; tabs: MenuTab[]; sub?: { label: string; href: string; tabs: MenuTab[] }[] };
export type FeeEd = { campuses: number; higher_ed: boolean } | null;

const plain = (p: NavPage): MenuTab => ({ href: p.href, label: p.label, ...(p.exact && { exact: true }), ...(p.ed && { ed: true as const }) });
const edOk = (p: NavPage, ed: FeeEd | undefined) => !p.ed || ed === undefined || (!!ed && (p.ed === "higher_ed" ? ed.higher_ed : ed.campuses > 0));

export const settingsFor = (c: Ctx, ed: FeeEd): SettingsGroup[] =>
  SETTINGS.map((g) => ({ name: g.name, pages: g.pages.filter((p) => p.show(c) && edOk(p, ed)) })).filter((g) => g.pages.length);

// The fee edition costs a database call, so only the fee layout (which draws the tabs of Fees) and the Settings page pass `ed`;
// without it every page is kept, for the menu to know which area an open page belongs to.
export function areaFor(c: Ctx, id: string, ed?: FeeEd): MenuArea | null {
  const a = AREAS.find((x) => x.id === id);
  if (!a) return null;
  const pages = a.pages.filter((p) => p.show(c) && edOk(p, ed));
  if (!pages.length) return null;
  const sub = pages.filter((p) => SUB[p.href] && SUB[p.href].id !== a.id).map((p) => ({ label: SUB[p.href].label, href: p.href, tabs: SUB[p.href].pages.filter((x) => x.show(c)).map(plain) }));
  // one page only: the menu says that page's name, so the menu word and the page title are the same
  return { id: a.id, label: pages.length === 1 ? pages[0].label : a.label, icon: a.icon, href: pages[0].href, tabs: pages.map(plain), ...(sub.length && { sub }) };
}

export function menuFor(c: Ctx): MenuArea[] {
  const settings: MenuArea = { id: "settings", label: "Settings", icon: "settings", href: "/settings", tabs: SETTINGS.flatMap((g) => g.pages).filter((p) => p.show(c)).map(plain) };
  const flat = (l: (NavPage & { icon: IconName })[]): MenuArea[] => l.filter((p) => p.show(c)).map((p) => ({ id: p.href, label: p.label, icon: p.icon, href: p.href, tabs: [plain(p)] }));
  if (c.itOnly) return flat(IT_ONLY);
  // without books the fee overview is the first page
  const homeHref = !c.books && c.feesReady && c.hasAny(["owner", "finance_head", "accountant", "approver", "auditor", "viewer"]) ? "/fees" : "/home";
  const home: MenuArea = { id: "home", label: "Home", icon: "home", href: homeHref, tabs: [{ href: homeHref, label: "Home", exact: true }] };
  if (isCashierOnly(c)) return [...(c.feesReady ? flat(CASHIER) : [home]), settings];
  const areas = AREAS.flatMap((a) => areaFor(c, a.id) ?? []);
  const operator: MenuArea[] = c.billing.platformOwner ? [{ id: "console", label: "Eternity console", icon: "pulse", href: "/console", tabs: [{ href: "/console", label: "Customers", exact: true }, { href: "/console/invoices", label: "Invoices" }] }] : [];
  return [home, ...areas, settings, ...operator];
}
