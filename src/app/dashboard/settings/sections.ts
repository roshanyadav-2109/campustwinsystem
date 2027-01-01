import { cache } from "react";
import { openableRoutes } from "@/core/routes";
import { ROUTES } from "@/editions/registry";
import type { Session } from "@/lib/session";
import { canOpen } from "@/lib/nav";

// The Settings sections this person may open here, in registry order. Only Settings pages: the IT pages share the "settings"
// menu group but have their own menu entry (they showed as "IT" four times in the Settings list).
export function settingsSections(session: Session) {
  return openableRoutes(ROUTES, session.navRole, session.school.modules, session.school.edition, session.accessTypes)
    .filter((r) => r.group === "settings" && r.href.startsWith("/dashboard/settings/"))
    // the same rule as the page itself: exam settings belong to the exam cell in colleges
    .filter((r) => canOpen(session.navRole, r.href, session.school.modules, session.school.edition, session.accessTypes));
}

// Plain headings for the Settings home, so 20-odd sections read as five groups.
export const GROUP_ORDER = ["Institution", "Teaching and exams", "Fees", "People and sign-in", "Messages and links"];
const GROUP_OF: Record<string, string> = {
  institution: "Institution", import: "Institution", transport: "Institution", "web-address": "Institution", admin: "Institution", support: "Institution", "close-institution": "Institution",
  classes: "Teaching and exams", programmes: "Teaching and exams", exams: "Teaching and exams", "exam-areas": "Teaching and exams", "report-cards": "Teaching and exams",
  "attendance-rules": "Teaching and exams", evaluation: "Teaching and exams", "student-menu": "Teaching and exams",
  fees: "Fees", payments: "Fees",
  teachers: "People and sign-in", positions: "People and sign-in", access: "People and sign-in", "sign-in": "People and sign-in", "official-email": "People and sign-in", "parent-codes": "People and sign-in", "access-log": "People and sign-in",
  messages: "Messages and links", files: "Messages and links", talk: "Messages and links", linked: "Messages and links", developer: "Messages and links",
};
// A few plain words, only where the name does not say what is inside.
const HELP: Record<string, string> = {
  import: "Upload students, staff and marks from Excel", "web-address": "The address people open", admin: "Your plan and what is used", support: "Let CampusTwin help you",
  "exam-areas": "Where students can take online tests", "attendance-rules": "When attendance can still be changed", evaluation: "Grades and how marks add up", "student-menu": "What students see",
  positions: "Who holds which post", access: "Who can sign in and what they open", "sign-in": "Google, Microsoft or email", "official-email": "Your own email addresses", "access-log": "Who opened or changed what",
  files: "Where files are kept, and for how long", linked: "Other Eternity products", developer: "For your software team", payments: "Take fees online",
};
export const settingsHelp = (href: string): string | undefined => HELP[href.replace("/dashboard/settings/", "")];
export function settingsGroup(href: string): string {
  const key = href.replace("/dashboard/settings/", "").split("/")[0];
  return GROUP_OF[key] ?? "Institution";
}

// The sections this person sees in the Settings list. The IT coordinator doesn't see Sign-in once
// the institution has a Head (the Head owns sign-in methods then).
export const visibleSettingsSections = cache(async (session: Session) => {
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
});
