// Plain helpers for the IT area, used on the server and in the browser.
// Where a "fix" goes, by area (checker) or issue key. Product pages open in the product.
const PRODUCT_HOST: Record<string, string> = { hr: "hrms", finance: "finance", desk: "desk", alumni: "alumni", placement: "placement", ops: "ops" };
export function productUrl(product: string, path = "/"): string {
  const base = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";
  return `https://${PRODUCT_HOST[product] ?? product}.${base}${path}`;
}

export function fixHref(area: string | null | undefined, personKind?: string, personId?: number): string | null {
  if (!area) return null;
  if (area.startsWith("roles:")) return productUrl(area.slice(6));
  switch (area) {
    case "campus_links": return "/dashboard/settings/linked";
    case "student_menu": return "/dashboard/settings/student-menu";
    case "records": return personKind === "student" && personId ? `/dashboard/students/${personId}` : "/dashboard/students/manage";
    default: return null;
  }
}

export const ISSUE_FIX: Record<string, string> = {
  machines_silent: productUrl("hr", "/"),
  punches_unmatched_staff: productUrl("hr", "/"),
  punches_unmatched_students: productUrl("ops", "/"),
  webhooks_failed: "/dashboard/settings/developer",
  campuses_unlinked: "/dashboard/settings/linked",
  imports_failed: "/dashboard/settings/import",
  signins_locked: "/dashboard/settings/access",
  office_personal_email: "/dashboard/settings/official-email",
  official_domains_missing: "/dashboard/settings/official-email",
};

export const PRODUCT_LABEL: Record<string, string> = {
  campustwin: "CampusTwin", finance: "Finance", hr: "HR", desk: "Desk", ops: "Operations", placement: "Placement", alumni: "Alumni", other: "Other",
};
export const STATUS_LABEL: Record<string, string> = { open: "Open", in_progress: "In progress", waiting: "Waiting on you", resolved: "Resolved" };
