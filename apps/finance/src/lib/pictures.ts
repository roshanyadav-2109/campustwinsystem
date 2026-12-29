// One picture of a real thing for every job, the same one wherever the job is offered (menu, home, settings), so a person finds it by looking and
// not by reading (owner, 29 Dec 2026). The pictures are our own (tools/three/objects, drawn by us) in public/pics.
export type PicName = "money" | "receipt" | "bank" | "calculator" | "calendar" | "leave" | "books" | "percent" | "chart" | "bell" | "clock" | "letter" | "approve" | "wallet" | "card" | "cheque" | "person" | "people" | "student" | "gear" | "briefcase" | "plant" | "door" | "salary" | "in" | "out" | "search" | "tablet";

const PIC: Record<string, PicName> = {
  "/home": "chart", "/approvals": "approve", "/fees/proofs": "tablet", "/fees/concession-approvals": "percent", "/fees/own-dates": "calendar", "/requests": "letter",
  "/fees": "chart", "/fees/collect": "money", "/fees/receipts": "receipt", "/fees/payers": "student", "/fees/defaulters": "clock", "/fees/day-close": "calculator", "/fees/demands": "books", "/fees/adjustments": "out",
  "/fees/cheques": "cheque", "/fees/reminders": "bell", "/fees/online": "card", "/bank/links": "tablet", "/fees/letters": "letter", "/fees/clearance": "approve", "/scholarships": "student",
  "/scholarships/applications": "approve", "/scholarships/payouts": "out", "/scholarships/renewals": "calendar", "/scholarships/government": "bank", "/scholarships/sponsors": "people", "/scholarships/portals": "clock", "/scholarships/reports": "chart",
  "/receipts": "in", "/invoices": "receipt", "/payments": "out", "/bills": "receipt", "/purchase-bills": "briefcase", "/bank/payments": "bank", "/bank/vendors": "people",
  "/bank": "bank", "/bank/import": "in", "/bank/match": "search", "/bank/reconcile": "approve", "/bank/cheques": "cheque", "/pdc": "calendar",
  "/journal": "books", "/contra": "wallet", "/notes": "receipt", "/accounts": "books", "/parties": "people", "/cost-centres": "chart", "/assets": "briefcase", "/assets/depreciation": "clock", "/assets/classes": "percent", "/funds": "salary", "/recurring": "calendar", "/linked": "tablet",
  "/memo": "letter", "/interest": "percent", "/forex": "salary", "/cost-categories": "chart",
  "/gst": "percent", "/gst/reconcile": "search", "/tds": "calculator", "/tds/challans": "bank", "/tds/return": "letter", "/tds/certificates": "receipt", "/tds/deduct": "out", "/tds/receivable": "in", "/tds/party": "person", "/gst/items": "books",
  "/reports": "chart", "/fees/reports": "chart", "/budgets": "wallet", "/groups": "people", "/audit": "search",
  "/settings": "gear", "/settings/details": "bank", "/settings/branding": "tablet", "/settings/roles": "people", "/settings/approvals": "approve", "/settings/admins": "person", "/settings/billing": "card", "/upgrade": "books",
  "/fees/years": "calendar", "/fees/structures": "money", "/fees/rules": "percent", "/fees/extras": "briefcase", "/fees/refund-policy": "out", "/fees/opening": "wallet",
  "/fees/gateways": "card", "/fees/gateways/import": "in", "/bank/links/setup": "tablet", "/gateway-changes": "clock", "/opening": "wallet", "/year-close": "calendar", "/bank/rules": "gear", "/gst/settings": "percent", "/tds/settings": "calculator",
  "/import": "in", "/import/vouchers": "receipt", "/export": "out", "/export/mapping": "books", "/settings/linked": "tablet", "/settings/campuses": "student", "/settings/developer": "gear",
  "/it": "gear", "/it/sign-in-help": "person", "/it/gateways": "card", "/it/issues": "bell", "/it/tickets": "letter", "/settings/currency": "salary", "/devices": "tablet", "/console": "chart",
};
export const picOf = (href: string): PicName => PIC[href] ?? "books";
