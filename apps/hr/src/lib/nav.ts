import { isClosed } from "@/lib/closed";
import type { Ctx } from "@/lib/context";
import type { IconName } from "@/components/icons";

// The menu. A line in the menu is an area; the pages of an area are the tabs at the top of each of its pages. A page belongs to
// one area only, so it is found in one place. What a person sees depends on who they are:
//   any staff member    their own things as a short flat list, the rest under More
//   HR, salary, owner   the office's work first, their own things under My own
//   IT coordinator      their own lines
// `also` lists other addresses that belong to the page (records opened from it), `more` puts it under the More tab.
export type NavPage = { href: string; label: string; also?: string[]; more?: boolean };
export type NavArea = { icon: IconName; label: string; pages: NavPage[]; settings?: boolean };
export type NavGroupDef = { label: string; icon: IconName; areas: NavArea[] };
export type Menu = { areas: NavArea[]; groups: NavGroupDef[] };

type Rule = NavPage & { when?: boolean };
const has = (c: Ctx, ...roles: string[]) => c.roles.some((r) => roles.includes(r));

export function menuFor(c: Ctx): Menu {
  const emp = !!c.employeeId;
  const approver = c.isAdmin || c.isManager;
  const editor = has(c, "hr_head", "hr_exec");
  const managePay = has(c, "payroll", "hr_head");
  const office = c.isAdmin || c.isOwner || editor || c.canSeePay;

  const placed = new Set<string>();
  // An area with the pages this person may open; a page already placed elsewhere is left out.
  const area = (icon: IconName, label: string, rules: Rule[], settings?: boolean): NavArea | null => {
    const pages = rules.filter((r) => r.when !== false && !placed.has(r.href) && !isClosed(c.closed, r.href)).map(({ href, label, also, more }) => ({ href, label, also, more }));
    pages.forEach((p) => placed.add(p.href));
    return pages.length ? { icon, label, pages, settings } : null;
  };
  const one = (icon: IconName, href: string, label: string, when = true, also?: string[]) => area(icon, label, [{ href, label, when, also }]);
  const keep = (list: (NavArea | null)[]) => list.filter((a): a is NavArea => !!a);

  // The IT coordinator (0974): settings and fixes, never data. Alone, they see only these lines.
  const it = () => keep([
    one("overview", "/it", "IT home", c.it),
    one("team", "/settings/roles", "Roles", c.it && !c.isAdmin),
    one("access", "/it/sign-in-help", "Help someone sign in", c.it),
    one("settings", "/settings/developer", "Connect other software", c.it && !c.isOwner && !c.isHrHead),
    one("attendance", "/it/machines", "Attendance machines", c.it),
    one("campuses", "/settings/campuses", "Link campuses", c.it && !c.isAdmin),
    one("alert", "/it/issues", "Problems", c.it),
    one("classes", "/it/tickets", "Ask Eternity for help", c.it),
  ]);
  if (c.itOnly) return { areas: it(), groups: [] };

  const hiring = () => area("briefcase", "Hiring", [
    { href: "/recruitment/pipeline", label: "Candidates", when: editor, also: ["/recruitment/applications"] },
    { href: "/recruitment/openings", label: "Jobs open", when: editor },
    { href: "/recruitment/requisitions", label: "New jobs asked for", when: editor || c.isManager },
    { href: "/recruitment/settings", label: "Hiring settings", when: editor },
  ]);
  const console_ = () => area("pulse", "Eternity console", [
    { href: "/console", label: "Customers", when: c.billing.platformOwner },
    { href: "/console/invoices", label: "Invoices", when: c.billing.platformOwner },
    { href: "/console/migrate", label: "CampusTwin history", when: c.billing.platformOwner },
    { href: "/status", label: "System status", when: c.billing.platformOwner },
  ]);
  // Everything about the person themselves that is not in the menu already.
  const own = () => keep([
    one("attendance", "/attendance", "My attendance", emp, ["/scan"]),
    area("leave", "My leave", [
      { href: "/leave", label: "My leave", when: emp },
      { href: "/leave/team", label: "Team leave", when: emp || approver },
      { href: "/leave/calendar", label: "Phone calendar", when: emp || approver },
    ]),
    one("fees", "/payslips", "My payslips", emp),
    one("staff", "/profile", "My profile", emp),
    one("exams", "/declaration", "Tax saving papers", emp),
    one("wallet", "/claims", "Money back", emp),
    one("fees", "/loans", "Loans and advance pay", emp),
    one("classes", "/exam-pay", "Exam duties", emp && c.examPay),
    one("pulse", "/appraisal", "Yearly review", emp),
    one("library", "/training", "Training", emp),
    one("students", "/promotion", "Promotion", emp),
    one("file", "/policies", "Policies", emp),
    one("admissions", "/jobs", "Open jobs", emp),
    one("classes", "/interviews", "Interviews", emp),
    one("new", "/onboarding", "Joining tasks", emp),
    one("announcements", "/my-requests", "My requests", emp),
    one("sign-out", "/exits", "Leaving the job", emp),
  ]);

  if (!office) {
    const areas = keep([
      one("home", "/home", "Home"),
      one("approve", "/approvals", "Approvals", approver || c.canDecide),
      area("team", "My team", [
        { href: "/employees", label: "Staff list", when: c.isManager },
        { href: "/register", label: "Attendance by day", when: c.isManager },
        { href: "/register/month", label: "Attendance by month", when: c.isManager },
        { href: "/probation", label: "Trial period", when: c.isManager && emp },
      ]),
      one("attendance", "/attendance", "Attendance", emp, ["/scan"]),
      area("leave", "Leave", [
        { href: "/leave", label: "My leave", when: emp },
        { href: "/leave/team", label: "Team leave", when: emp || approver },
        { href: "/leave/calendar", label: "Phone calendar", when: emp || approver },
      ]),
      one("fees", "/payslips", "Payslips", emp),
      one("wallet", "/claims", "Money back", emp || approver),
      one("chats", "/chat", "Chat"),
      one("file", "/policies", "Policies", emp),
      one("campuses", "/group", "All institutions", c.groups.length > 0),
    ]);
    const more = keep([...own(), hiring()]);
    const itLines = it();
    return { areas: keep([...areas, console_()]), groups: [{ label: "More", icon: "apps" as const, areas: more }, { label: "IT", icon: "laptop" as const, areas: itLines }].filter((g) => g.areas.length) };
  }

  const areas = keep([
    one("home", "/home", "Home"),
    area("approve", "Approvals", [
      { href: "/approvals", label: "Approvals", when: approver || c.canDecide },
      { href: "/requests", label: "Requests from Desk", when: c.isAdmin },
    ]),
    area("team", "Staff", [
      { href: "/employees", label: "Staff list", when: approver },
      { href: "/onboarding", label: "New joiners", when: editor },
      { href: "/probation", label: "Trial period", when: editor || (c.isManager && emp) },
      { href: "/exits", label: "Leaving", when: editor, also: ["/settlement"] },
      { href: "/letters", label: "Letters", when: editor },
      { href: "/appraisal", label: "Yearly review", when: editor },
      { href: "/promotion", label: "Promotion", when: editor, more: true },
      { href: "/training", label: "Training", when: editor, more: true },
      { href: "/policies", label: "Policies", when: editor, more: true },
      { href: "/documents/expiring", label: "Papers ending soon", when: editor, more: true },
    ]),
    area("attendance", "Attendance", [
      { href: "/register", label: "By day", when: approver },
      { href: "/register/month", label: "By month", when: approver },
      { href: "/attendance/shifts", label: "Shifts", when: c.isAdmin },
      { href: "/attendance/import", label: "Bring in machine attendance", when: c.isAdmin },
      { href: "/attendance/machines", label: "Attendance machines", when: c.isAdmin },
      { href: "/attendance/qr", label: "QR codes", when: c.isAdmin },
    ]),
    area("leave", "Leave", [
      { href: "/leave/team", label: "Team leave", when: c.isAdmin },
      { href: "/leave/policy", label: "Leave types", when: c.isAdmin },
      { href: "/leave/holidays", label: "Holidays", when: c.isAdmin },
      { href: "/opening", label: "Starting balances", when: editor && !c.canSeePay },
      { href: "/leave/calendar", label: "Phone calendar", when: c.isAdmin && !emp },
    ]),
    area("rupee", "Salary", [
      { href: "/payroll", label: "Monthly salary", when: c.canSeePay || c.isOwner },
      { href: "/payroll/pay", label: "Staff salaries", when: c.canSeePay },
      { href: "/payroll/work", label: "This month's pay", when: c.canSeePay },
      { href: "/claims", label: "Money back", when: c.canSeePay },
      { href: "/loans", label: "Loans and advance pay", when: c.canSeePay },
      { href: "/statutory", label: "PF, ESI and tax", when: c.canSeePay },
      { href: "/statutory/challans", label: "Paid to government", when: c.canSeePay },
      { href: "/payroll/exam-pay", label: "Exam duty pay", when: c.examPay && c.canSeePay, more: true },
      { href: "/declaration", label: "Tax saving papers", when: managePay, more: true },
      { href: "/exits", label: "Leaving", when: c.canSeePay, also: ["/settlement"], more: true },
      { href: "/payroll/people", label: "PF and bank details", when: c.canSeePay, more: true },
      { href: "/statutory/options", label: "PF and ESI choices", when: c.canSeePay, more: true },
      { href: "/payroll/setup", label: "How salary is made", when: managePay, more: true },
      { href: "/payroll/accounting", label: "Link to accounts", when: c.canSeePay, more: true },
      { href: "/opening", label: "Starting balances", when: managePay || editor, more: true },
      { href: "/archive", label: "Old payslips", when: c.canSeePay, more: true },
    ]),
    one("wallet", "/claims", "Money back", !emp && approver),
    hiring(),
    area("overview", "Reports", [
      { href: "/reports", label: "Reports", when: editor || c.canSeePay || c.isOwner },
      // Head office group view (0877): only people who may see a trust group's figures
      { href: "/group", label: "All institutions", when: c.groups.length > 0 },
    ]),
    one("chats", "/chat", "Chat"),
  ]);
  const itLines = it();
  const settings = area("settings", "Settings", [{ href: "/settings", label: "Settings", when: c.isAdmin }, ...settingsGroups(c).flatMap((g) => g.pages)], true);
  const consoleArea = console_();
  const mine = own();
  return {
    areas: keep([...areas, settings, consoleArea]),
    groups: [{ label: "My own", icon: "staff" as const, areas: mine }, { label: "IT", icon: "laptop" as const, areas: itLines }].filter((g) => g.areas.length),
  };
}

// The Settings page: every set-up page that is not a tab of its own area, in groups.
export function settingsGroups(c: Ctx): { label: string; pages: NavPage[] }[] {
  if (!c.isAdmin) return [];
  const head = c.isOwner || c.isHrHead;
  const groups: { label: string; pages: Rule[] }[] = [
    { label: "Your institution", pages: [
      { href: "/settings/branding", label: "Name, logo and year" },
      { href: "/organisation", label: "Departments and job titles" },
      { href: "/settings/locations", label: "Locations" },
      { href: "/settings/group", label: "All your institutions", when: head },
    ] },
    { label: "Who can sign in", pages: [
      { href: "/settings/roles", label: "Roles" },
      { href: "/settings/admins", label: "Main admin", when: head },
      { href: "/settings/directory", label: "Staff from Google or Microsoft", when: head },
      { href: "/settings/access-log", label: "Who opened what", when: head },
      { href: "/settings/data-protection", label: "Personal data", when: head },
    ] },
    { label: "Messages", pages: [
      { href: "/notifications/delivery", label: "Email and WhatsApp", when: head },
      { href: "/chat/settings", label: "Chat rules" },
      { href: "/settings/meetings", label: "Video interviews", when: head },
    ] },
    { label: "Links with other software", pages: [
      { href: "/settings/linked", label: "Eternity products", when: head },
      { href: "/settings/campuses", label: "Link campuses", when: head },
      { href: "/settings/payments", label: "Pay by bank", when: head },
      { href: "/settings/developer", label: "Connect other software", when: head },
    ] },
    { label: "Plan and help", pages: [
      { href: "/settings/billing", label: "Plan and bills", when: head },
      { href: "/it/issues", label: "Problems", when: c.isOwner && !c.it },
      { href: "/it/tickets", label: "Ask Eternity for help", when: c.isOwner && !c.it },
    ] },
  ];
  return groups.map((g) => ({ label: g.label, pages: g.pages.filter((p) => p.when !== false && !isClosed(c.closed, p.href)).map(({ href, label }) => ({ href, label })) })).filter((g) => g.pages.length);
}
