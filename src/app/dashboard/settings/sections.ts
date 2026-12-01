import { openableRoutes } from "@/core/routes";
import { ROUTES } from "@/editions/registry";
import type { Session } from "@/lib/session";

// The Settings sections this person may open here, in registry order.
export function settingsSections(session: Session) {
  return openableRoutes(ROUTES, session.navRole, session.school.modules, session.school.edition, session.accessTypes)
    .filter((r) => r.group === "settings" && r.href !== "/dashboard/settings");
}

// Plain headings for the Settings list, so 20-odd sections read as five groups.
export const GROUP_ORDER = ["Institution", "Academics", "Money", "People and access", "Integrations"];
const GROUP_OF: Record<string, string> = {
  institution: "Institution", programmes: "Institution", positions: "People and access", classes: "Academics", "report-cards": "Academics",
  exams: "Academics", "exam-areas": "Academics", "attendance-rules": "Academics", evaluation: "Academics", "student-menu": "Academics",
  teachers: "People and access", access: "People and access", "sign-in": "People and access", "access-log": "People and access",
  admin: "People and access", support: "People and access", fees: "Money", payments: "Money", transport: "Institution",
  messages: "Integrations", meritto: "Integrations", files: "Integrations", talk: "Integrations",
  import: "Institution", "parent-codes": "People and access", developer: "Integrations", linked: "Integrations",
};
export function settingsGroup(href: string): string {
  const key = href.replace("/dashboard/settings/", "").split("/")[0];
  return GROUP_OF[key] ?? "Institution";
}

// The sections this person sees in the Settings list. The ERP coordinator doesn't see Sign-in once
// the institution has a Head (the Head owns sign-in methods then).
export async function visibleSettingsSections(session: Session) {
  const all = settingsSections(session);
  const isAdmin = session.staffRole === "office" || session.staffRole === "principal" || session.navRole === "management";
  if (!session.erpCoordinator || isAdmin) return all;
  const { getOwnerSettings } = await import("@/lib/data/management");
  const owner = await getOwnerSettings();
  return owner.management_here ? all.filter((r) => r.href !== "/dashboard/settings/sign-in") : all;
}
