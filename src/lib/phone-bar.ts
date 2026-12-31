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
  office: ["/dashboard/fees", "/dashboard/students"],
};
const HIGHER: Partial<Record<NavRole, string[]>> = {
  student: ["/dashboard/schedule", "/dashboard/courses", "/dashboard/results"],
  guardian: ["/dashboard/attendance", "/dashboard/results", "/dashboard/fees"],
  class_teacher: ["/dashboard/lectures", "/dashboard/leave", "/dashboard/marks"],
  subject_teacher: ["/dashboard/lectures", "/dashboard/marks", "/dashboard/schedule"],
  principal: ["/dashboard/overview", "/dashboard/hr", "/dashboard/announcements"],
  office: ["/dashboard/students", "/dashboard/hr"],
};

const EXAM_OFFICE = ["/dashboard/exam-timetable", "/dashboard/marks", "/dashboard/results", "/dashboard/seating"];

export function phoneBarHrefs(role: NavRole, edition: Edition, menu: string[]): string[] {
  const want = menu.includes("/dashboard/exam-cell") && !menu.includes("/dashboard/students") ? EXAM_OFFICE : (edition === "school" ? SCHOOL : HIGHER)[role] ?? [];
  const picked = want.filter((h) => menu.includes(h));
  for (const h of menu) {
    if (picked.length >= 3) break;
    if (h !== "/dashboard" && !picked.includes(h)) picked.push(h);
  }
  return picked.slice(0, 3);
}

// The first group of the second menu on a computer (design, 24 Dec 2026): the pages this person opens every day, in the
// order of the day, the same in every section. Only pages in the person's own menu are used; where fewer than three are left
// (or the role has no list of its own) the phone bar's pages fill it up to three.
const DAY_SCHOOL: Partial<Record<NavRole, string[]>> = {
  student: ["schedule", "homework", "attendance", "exam-timetable", "progress", "fees", "report-cards"],
  guardian: ["schedule", "homework", "attendance", "progress", "exam-timetable", "fees"],
  class_teacher: ["schedule", "attendance", "marks", "homework", "lessons", "leave"],
  subject_teacher: ["schedule", "attendance", "marks", "homework", "lessons", "exam-timetable"],
  principal: ["attendance", "marks", "students", "schedule", "substitutions", "report-cards"],
  office: ["students", "attendance", "schedule", "fees", "substitutions", "exam-timetable"],
  management: ["overview", "students", "attendance", "marks", "fees", "report-cards"],
};
const DAY_HIGHER: Partial<Record<NavRole, string[]>> = {
  student: ["schedule", "lectures", "homework", "results", "exam-timetable", "fees"],
  guardian: ["schedule", "attendance", "results", "exam-timetable", "fees", "report-cards"],
  class_teacher: ["schedule", "lectures", "marks", "homework", "lessons", "leave"],
  subject_teacher: ["schedule", "lectures", "marks", "homework", "lessons", "exam-timetable"],
  principal: ["overview", "lectures", "results", "students", "schedule", "exam-timetable"],
  office: ["students", "lectures", "schedule", "fees", "marks", "exam-timetable"],
  management: ["overview", "lectures", "results", "students", "fees", "exam-timetable"],
};
const DAY_HOD = ["schedule", "lectures", "marks", "attendance", "students", "workload"];
const DAY_EXAM_OFFICE = ["exam-timetable", "seating", "question-papers", "scripts", "marks", "results"];

export function dailyHrefs(role: NavRole, edition: Edition, types: string[], menu: string[]): string[] {
  const teacher = role === "class_teacher" || role === "subject_teacher";
  const day = types.some((t) => t === "exams_head" || t === "exams_deputy" || t === "exams_staff") && !teacher ? DAY_EXAM_OFFICE
    : types.includes("dept_head") ? DAY_HOD
    : (edition === "school" ? DAY_SCHOOL : DAY_HIGHER)[role] ?? [];
  const picked = day.map((p) => `/dashboard/${p}`).filter((h) => menu.includes(h)).slice(0, 6);
  for (const h of phoneBarHrefs(role, edition, menu)) if (picked.length < 3 && !picked.includes(h)) picked.push(h);
  return picked;
}
