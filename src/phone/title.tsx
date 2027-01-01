"use client";
// The name of the page at the top of a phone, as phone apps have it, with the arrow back before it. The pages of the bottom bar are
// one press away already, so they have no arrow.
import Link from "@/components/ui/hover-link";
import { useCrumbTail, type CrumbLink } from "@/ui/breadcrumbs";
import { Icon } from "@/ui/icon";

/** Names short enough for one line of the bottom bar. */
export const SHORT: Record<string, string> = {
  "/dashboard/announcements": "Notices", "/dashboard/exam-timetable": "Exams", "/dashboard/overview": "Overview", "/dashboard/leave": "Leave", "/dashboard/report-cards": "Reports",
  "/dashboard/lectures": "Attendance", "/dashboard/seating": "Seating", "/dashboard/exam-cell/exemptions": "Exemptions",
};

export function PhoneTitle({ trail, name, top, home }: { trail: CrumbLink[]; name: string | null; top: boolean; /** a home page greets, it has no title */ home?: boolean }) {
  const tail = useCrumbTail();
  const inside = tail.length > 0; // something opened below the menu page has its own name on the page
  const parent = (inside ? trail : trail.slice(0, -1)).at(-1);
  const words = (inside ? parent?.label : name ?? parent?.label)?.replace(/ and topics$/, ""); // "Attendance and topics": the tabs say the rest
  // a page the menu does not list (My requests from a bell, a class from a link) says its own name (level.css) and leads home
  if (!words) return home ? null : <Link prefetch={false} href="/dashboard" aria-label="Back to Home" className="ph-title is-bare lg:hidden"><Icon name="chevron-left" size={24} /></Link>;
  return parent && !(top && !inside)
    ? <Link prefetch={false} href={parent.href} aria-label={`Back to ${parent.label}`} className="ph-title lg:hidden"><Icon name="chevron-left" size={24} /><b>{words}</b></Link>
    : <p aria-hidden className="ph-title lg:hidden"><b>{words}</b></p>;
}
