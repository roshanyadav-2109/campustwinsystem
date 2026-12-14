import { openableRoutes } from "@/core/routes";
import { ROUTES } from "@/editions/registry";
import type { Session } from "@/lib/session";

// The Settings sections this person may open here, in registry order. Only Settings pages: the IT pages share the "settings"
// menu group but have their own menu entry (they showed as "IT" four times in the Settings list).
export function settingsSections(session: Session) {
  return openableRoutes(ROUTES, session.navRole, session.school.modules, session.school.edition, session.accessTypes)
    .filter((r) => r.group === "settings" && r.href.startsWith("/dashboard/settings/"));
}

// Plain headings for the Settings list, so 20-odd sections read as five groups.
export const GROUP_ORDER = ["Institution", "Academics", "Money", "People and access", "Integrations"];
const GROUP_OF: Record<string, string> = {
  institution: "Institution", programmes: "Institution", positions: "People and access", classes: "Academics", "report-cards": "Academics",
  exams: "Academics", "exam-areas": "Academics", "attendance-rules": "Academics", evaluation: "Academics", "student-menu": "Academics",
  teachers: "People and access", access: "People and access", "sign-in": "People and access", "access-log": "People and access",
  admin: "People and access", support: "People and access", fees: "Money", payments: "Money", transport: "Institution",
  messages: "Integrations", files: "Integrations", talk: "Integrations",
  import: "Institution", "web-address": "Institution", "official-email": "People and access", "parent-codes": "People and access", "close-institution": "People and access", developer: "Integrations", linked: "Integrations",
};
export function settingsGroup(href: string): string {
  const key = href.replace("/dashboard/settings/", "").split("/")[0];
  return GROUP_OF[key] ?? "Institution";
}

// The sections this person sees in the Settings list. The IT coordinator doesn't see Sign-in once
// the institution has a Head (the Head owns sign-in methods then).
export async function visibleSettingsSections(session: Session) {
  let all = settingsSections(session);
  // a school has its own web address only once the CampusTwin team switches it on (0901)
  if (session.school.edition === "school" && all.some((r) => r.href === "/dashboard/settings/web-address")) {
    const { createClient } = await import("@/lib/supabase/server");
    const { data } = await (await createClient()).rpc("web_address_get" as never, { p_product: "campustwin", p_org: null } as never);
    if (!(data as { allowed?: boolean } | null)?.allowed) all = all.filter((r) => r.href !== "/dashboard/settings/web-address");
  }
  // closing the institution: the account's main admin only (0930)
  if (all.some((r) => r.href === "/dashboard/settings/close-institution")) {
    const { createClient } = await import("@/lib/supabase/server");
    const { data } = await (await createClient()).rpc("closure_mine" as never);
    if (!((data as unknown[] | null)?.length)) all = all.filter((r) => r.href !== "/dashboard/settings/close-institution");
  }
  const isAdmin = session.staffRole === "office" || session.staffRole === "principal" || session.navRole === "management";
  if (!session.erpCoordinator || isAdmin) return all;
  const { getOwnerSettings } = await import("@/lib/data/management");
  const owner = await getOwnerSettings();
  return owner.management_here ? all.filter((r) => r.href !== "/dashboard/settings/sign-in") : all;
}
