// The side menu, read from the route registry (src/editions/registry.ts).
// Kept as the import path the rest of the app already uses.
import type { IconComponent } from "@/components/icons";
import type { Edition } from "@/core/edition";
import { menuRoutes, moduleOn, moduleSoon, openableRoutes, SOON_MODULES, soonRoutes, type GateModule, type NavGroup, type NavRole, type RouteDef } from "@/core/routes";
import { ROUTES } from "@/editions/registry";

export type { GateModule, NavGroup, NavRole };
export { moduleOn };

export type NavItem = RouteDef & { icon: IconComponent };

// Colleges and universities (owner, 13 Dec 2026; migration 1004): the exam cell is its own office. These exam-cell pages open
// for the head, the office and management only through an exam position (or the exam-cell login); they see results instead.
// Teachers keep the pages their exam duties give them (papers they set, scripts they value, invigilation).
const HE_EXAM_WORK = new Set(["/dashboard/exam-cell", "/dashboard/exam-cell/online", "/dashboard/seating", "/dashboard/question-papers",
  "/dashboard/scripts", "/dashboard/invigilation", "/dashboard/transcripts", "/dashboard/supplementary", "/dashboard/revaluation",
  "/dashboard/marks", "/dashboard/settings/exam-areas", "/dashboard/settings/evaluation"]);
const EXAM_POSITION_TYPES = ["exams_head", "exams_deputy", "exams_staff"];
function heExamClosed(r: RouteDef, role: NavRole, edition: Edition, types: string[]): boolean {
  // promotion is run by the office (the Registrar's office) or the exam cell and approved by the principal, as in other ERPs; management only reads
  // The page refuses management, and in a school anyone but the office, the principal and a class teacher, so no menu line either.
  if (r.href === "/dashboard/promotion" && (role === "management" || (edition === "school" && !["office", "principal", "class_teacher"].includes(role)))) return true;
  return (edition === "college" || edition === "university") && HE_EXAM_WORK.has(r.href)
    && (role === "principal" || role === "office" || role === "management") && !types.some((t) => EXAM_POSITION_TYPES.includes(t));
}

// NOTE: the AI "Twin" tab is intentionally NOT in the registry yet: its page
// lives on an un-merged branch. Add it (and "twin" to the console module
// toggles) when the Twin feature ships.

// A section of the menu opens on its first page, so its main page stands first (tester, 25 Dec 2026: Students opened
// Scholarships, Settings opened IT). The rest keep registry order; the Settings pages follow the order of setting up.
const FIRST: Partial<Record<NavGroup, string[]>> = {
  students: ["students", "details"],
  campus: ["front-desk", "library", "transport", "hostel", "facilities", "requests", "purchase"],
  staff: ["allotments", "workload", "hr"],
  settings: ["settings", ...["institution", "classes", "programmes", "teachers", "positions", "exams", "fees", "access", "sign-in", "messages", "files"].map((p) => `settings/${p}`)],
};
function mainFirst(items: NavItem[]): NavItem[] {
  const out = [...items];
  for (const [group, pages] of Object.entries(FIRST)) {
    const rank = (i: NavItem) => { const at = pages.indexOf(i.href.replace("/dashboard/", "")); return at < 0 ? pages.length : at; };
    const own = items.filter((i) => i.group === group).sort((a, b) => rank(a) - rank(b));
    let n = 0;
    items.forEach((i, at) => { if (i.group === group) out[at] = own[n++]; });
  }
  return out;
}

/** Menu entries for a role here: registry order, each section's main page first. */
// trim (src/lib/menu-trim.ts): pages to leave out of the menu because they don't apply to this person right now
// (they stay openable), and whether a teacher's position pages go under their own "duties" heading.
// rename: href -> label key, for the same page named in that person's own words (e.g. a college student's "Assignments")
export type MenuTrim = { hide?: string[]; duties?: boolean; dutyPages?: string[]; rename?: Record<string, string> };
export function navFor(role: NavRole, enabled: Record<string, boolean> | undefined, edition: Edition, types: string[] = [], trim?: MenuTrim): NavItem[] {
  const hide = new Set(trim?.hide ?? []);
  return mainFirst(menuRoutes(ROUTES, role, enabled, edition, types)
    .filter((r): r is NavItem => !!r.icon && !hide.has(r.href) && !heExamClosed(r, role, edition, types))
    .map((r) => (trim?.rename?.[r.href] ? { ...r, labelKey: trim.rename[r.href] } : r))
    .map((r) => (r.href === "/dashboard/settings" ? { ...r, labelKey: "nav.settingsHome" } : r))
    .map((r) => (trim?.duties && (!r.roles.includes(role) || trim.dutyPages?.includes(r.href)) ? { ...r, group: "duties" as const } : r)));
}

/** Whether a role may open a page here, listed in the menu or not. */
export function canOpen(role: NavRole, href: string, enabled: Record<string, boolean> | undefined, edition: Edition, types: string[] = []): boolean {
  return openableRoutes(ROUTES, role, enabled, edition, types).some((r) => r.href === href && !heExamClosed(r, role, edition, types));
}

/** The "coming soon" line for a page this role would open here once its module starts; null when that is not the case. */
export function soonTitle(role: NavRole, href: string, enabled: Record<string, boolean> | undefined, edition: Edition, types: string[] = []): string | null {
  const r = soonRoutes(ROUTES, role, enabled, edition, types).find((x) => x.href === href && !heExamClosed(x, role, edition, types));
  return r ? SOON_MODULES[moduleSoon(r.module, enabled)!].title : null;
}
