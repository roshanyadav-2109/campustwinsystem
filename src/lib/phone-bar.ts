import type { Edition } from "@/core/edition";
import type { NavRole } from "@/lib/nav";

// The phone bar at the bottom of the screen: Home, the three pages this role opens most days, and Menu.
// Only pages in the person's own menu are used; any left over are filled from the top of their menu.
const SCHOOL: Partial<Record<NavRole, string[]>> = {
  student: ["/dashboard/schedule", "/dashboard/homework", "/dashboard/exam-timetable"],
  guardian: ["/dashboard/homework", "/dashboard/attendance", "/dashboard/fees"],
  class_teacher: ["/dashboard/attendance", "/dashboard/leave", "/dashboard/marks"],
  subject_teacher: ["/dashboard/attendance", "/dashboard/marks", "/dashboard/homework"],
  principal: ["/dashboard/attendance", "/dashboard/hr", "/dashboard/announcements"],
  office: ["/dashboard/fees", "/dashboard/students", "/dashboard/admissions"],
};
const HIGHER: Partial<Record<NavRole, string[]>> = {
  student: ["/dashboard/schedule", "/dashboard/courses", "/dashboard/results"],
  guardian: ["/dashboard/attendance", "/dashboard/results", "/dashboard/fees"],
  class_teacher: ["/dashboard/lectures", "/dashboard/leave", "/dashboard/marks"],
  subject_teacher: ["/dashboard/lectures", "/dashboard/marks", "/dashboard/schedule"],
  principal: ["/dashboard/overview", "/dashboard/hr", "/dashboard/announcements"],
  office: ["/dashboard/students", "/dashboard/admissions", "/dashboard/hr"],
};

export function phoneBarHrefs(role: NavRole, edition: Edition, menu: string[]): string[] {
  const want = (edition === "school" ? SCHOOL : HIGHER)[role] ?? [];
  const picked = want.filter((h) => menu.includes(h));
  for (const h of menu) {
    if (picked.length >= 3) break;
    if (h !== "/dashboard" && !picked.includes(h)) picked.push(h);
  }
  return picked.slice(0, 3);
}
