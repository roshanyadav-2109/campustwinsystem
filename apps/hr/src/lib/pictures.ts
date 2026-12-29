// One picture of a real thing for every job, the same one wherever the job is offered (menu, home, settings), so a person finds it by looking and
// not by reading (owner, 29 Dec 2026). The pictures are our own (tools/three/objects, drawn by us) in public/pics.
export type PicName = "money" | "receipt" | "bank" | "calculator" | "calendar" | "leave" | "books" | "percent" | "chart" | "bell" | "clock" | "letter" | "approve" | "wallet" | "card" | "person" | "people" | "student" | "gear" | "briefcase" | "plant" | "door" | "salary" | "in" | "out" | "search" | "tablet" | "chat" | "cake" | "trophy" | "shield" | "machine" | "qr" | "cheque";

const PIC: Record<string, PicName> = {
  "/home": "chart", "/approvals": "approve", "/requests": "letter", "/employees": "people", "/employees/new": "person", "/onboarding": "person", "/probation": "clock", "/exits": "door", "/letters": "letter", "/appraisal": "trophy",
  "/promotion": "trophy", "/training": "student", "/policies": "shield", "/documents/expiring": "bell", "/register": "clock", "/register/month": "calendar", "/attendance": "clock", "/attendance/shifts": "calendar",
  "/attendance/import": "in", "/attendance/machines": "machine", "/it/machines": "machine", "/attendance/qr": "qr", "/leave": "leave", "/leave/team": "leave", "/leave/policy": "plant", "/leave/holidays": "calendar", "/leave/calendar": "tablet",
  "/opening": "wallet", "/payroll": "money", "/payroll/pay": "salary", "/claims": "in", "/loans": "wallet", "/statutory": "calculator", "/statutory/challans": "bank", "/payroll/exam-pay": "approve", "/exam-pay": "approve", "/declaration": "percent",
  "/payroll/people": "card", "/statutory/options": "gear", "/payroll/setup": "books", "/payroll/accounting": "bank", "/archive": "receipt", "/payslips": "receipt", "/profile": "person",
  "/recruitment/pipeline": "people", "/recruitment/openings": "briefcase", "/recruitment/requisitions": "letter", "/recruitment/settings": "gear", "/jobs": "briefcase", "/interviews": "chat", "/my-requests": "letter",
  "/reports": "chart", "/group": "bank", "/chat": "chat", "/settings": "gear", "/settings/branding": "bank", "/organisation": "people", "/settings/locations": "door", "/settings/group": "bank", "/settings/roles": "people", "/settings/admins": "person",
  "/settings/directory": "in", "/settings/access-log": "search", "/settings/data-protection": "shield", "/notifications/delivery": "bell", "/chat/settings": "chat", "/settings/meetings": "tablet", "/settings/linked": "tablet", "/settings/campuses": "student",
  "/settings/payments": "out", "/settings/developer": "gear", "/settings/billing": "card", "/it": "gear", "/it/issues": "bell", "/it/tickets": "letter", "/it/sign-in-help": "person", "/console": "chart", "/console/invoices": "receipt", "/console/migrate": "books", "/status": "bell",
};
export const picOf = (href: string): PicName => PIC[href] ?? "books";
