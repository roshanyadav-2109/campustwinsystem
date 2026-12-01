// The route registry: every dashboard page, who may open it, which module and
// editions it belongs to, where it sits in the menu, and whether it shows in
// the menu at all. The side menu AND the page guard both read this list, so a
// page leaving the menu (for example into Settings) never locks it by accident.
import type { IconComponent } from "@/components/icons";
import type { Edition } from "@/core/edition";

export type NavRole = "student" | "guardian" | "subject_teacher" | "class_teacher" | "principal" | "office" | "transport" | "management" | "support";

// Paid modules an institution can switch on or off. Pages with no module are
// always available.
// student_fees / student_leave: a school's choice to show Fees and Leave to students (0252; parents handle them by default).
export type GateModule = "twin" | "fees" | "library" | "homework" | "admissions" | "hr" | "transport" | "hostel" | "student_fees" | "student_leave" | "facilities";

/** The fixed places of the menu, the same for every edition. */
// "duties": pages a teacher has because of a position they hold (exam cell, HoD...), listed under their own heading
export type NavGroup = "home" | "academics" | "students" | "fees" | "campus" | "staff" | "duties" | "settings";
export const NAV_GROUPS: NavGroup[] = ["home", "academics", "students", "fees", "campus", "staff", "duties", "settings"];

export type RouteDef = {
  href: string;
  labelKey: string;
  icon?: IconComponent;
  roles: NavRole[];
  module?: GateModule;
  /** Editions the page exists in; absent = every edition. */
  editions?: Edition[];
  group: NavGroup;
  /** false = may be opened, but not listed in the side menu. */
  menu?: boolean;
  /** Access types (from positions) that also open the page, whatever the role. */
  types?: string[];
};

export const ALL_ROLES: NavRole[] = ["student", "guardian", "subject_teacher", "class_teacher", "principal", "office"];

export function moduleOn(module: GateModule | undefined, enabled: Record<string, boolean> | undefined): boolean {
  if (!module) return true;
  return !!enabled?.[module];
}

export function editionOn(route: RouteDef, edition: Edition | undefined): boolean {
  return !route.editions || !edition || route.editions.includes(edition);
}

/** Pages this role may open here (menu or not). */
// Management (the institution's top head) may open every page the principal or office can, read-only
// (the database gives it read rules and no write rules), plus pages listed for it.
const opensFor = (r: RouteDef, role: NavRole) => r.roles.includes(role) || (role === "management" && (r.roles.includes("principal") || r.roles.includes("office")));

export function openableRoutes(routes: RouteDef[], role: NavRole, enabled?: Record<string, boolean>, edition?: Edition, types: string[] = []): RouteDef[] {
  return routes.filter((r) => (opensFor(r, role) || !!r.types?.some((t) => types.includes(t))) && moduleOn(r.module, enabled) && editionOn(r, edition));
}

/** The side menu: openable pages that are listed, one entry per address. */
export function menuRoutes(routes: RouteDef[], role: NavRole, enabled?: Record<string, boolean>, edition?: Edition, types: string[] = []): RouteDef[] {
  const seen = new Set<string>();
  return openableRoutes(routes, role, enabled, edition, types)
    .filter((r) => r.menu !== false)
    .filter((r) => (seen.has(r.href) ? false : (seen.add(r.href), true)));
}
