// How the shell shows a person's menu on a computer. It takes the menu as navFor() gives it (registry, modules, edition,
// positions and menu-trim already applied) and only arranges it: which section of the black bar a page stands in, which
// pages come first every day, and the group headings. It never drops a page: scripts/test-shell-menu.mjs proves that for
// every role, edition and position.
import type { Edition } from "@/core/edition";
import { NAV_GROUPS, type NavGroup, type NavRole } from "@/core/routes";
import { dailyHrefs } from "@/lib/phone-bar";

/** The sections of the black bar: the menu's groups, with exams (and the exam cell's records) apart where exams are the work. */
export type SectionId = NavGroup | "exams" | "records";
const ORDER: SectionId[] = NAV_GROUPS.flatMap((g): SectionId[] => (g === "academics" ? ["academics", "exams", "records"] : [g]));

/** Up to this many pages all stand in the black bar, with no second menu. */
export const FEW = 7;

type Item = { href: string; labelKey: string; group: NavGroup };
export type MenuGroup<T> = { name: string; items: T[] };
export type MenuSection<T> = { id: SectionId; label: string; /** where the black bar's link goes */ first: T | null; items: T[]; /** the second menu */ groups: MenuGroup<T>[] };
export type ShellMenu<T> = { /** the black bar holds the pages themselves */ few: boolean; pages: T[]; /** phones only; the second menu does not show them */ daily: T[]; sections: MenuSection<T>[]; /** TALK on its own address: last in the black bar */ talk: T | null };

const LABEL: Record<SectionId, string> = {
  home: "Home", academics: "Academics", exams: "Exams", records: "Records", students: "Students", fees: "Fees",
  campus: "Campus", staff: "Staff", duties: "Duties", settings: "Settings",
};

// Messages stand with Home for everyone.
const HOME = new Set(["announcements", "calendar", "forms", "contacts"].map((p) => `/dashboard/${p}`));
const RECORDS = new Set(["transcripts", "graduation", "promotion", "courses"].map((p) => `/dashboard/${p}`));

// Group headings inside a section, in this order. Pages not listed stand under the section's own name, first.
const HEADINGS: string[] = [];
const GROUPS: Record<string, string> = {};
const heading = (name: string, pages: string) => { HEADINGS.push(name); for (const p of pages.split(" ")) GROUPS[`/dashboard/${p}`] = name; };
heading("Classroom", "attendance schedule lessons homework lectures discuss courses projects certification-courses");
heading("Exams", "exam-timetable tests marks results report-cards exam-cell seating scripts question-papers invigilation revaluation supplementary relaxations returns transcripts graduation");
heading("Insights", "progress reports accreditation outcomes outcomes/surveys course-feedback research");
heading("Records", "students students/manage details portfolio id-card");
heading("Admissions", "admissions admissions/meritto front-desk promotion");
heading("Care", "leave discipline health health-room");
heading("Messages", "announcements forms calendar contacts talk");
heading("Services", "transport transport/riders library hostel inventory purchase gate-scan facilities requests clubs twin");
heading("Teaching", "allotments workload substitutions");

const isTeacher = (r: NavRole) => r === "class_teacher" || r === "subject_teacher";

function sectionOf(i: Item, role: NavRole, examOffice: boolean): SectionId {
  if (HOME.has(i.href)) return "home";
  if (examOffice && RECORDS.has(i.href)) return "records";
  if (i.group === "academics" && (examOffice || isTeacher(role) || role === "support") && GROUPS[i.href] === "Exams") return "exams";
  return i.group;
}

function labelOf(id: SectionId, role: NavRole, items: Item[]): string {
  if (id === "academics" && (isTeacher(role) || role === "support")) return "Teaching";
  if (id === "students" && role === "student") return "Profile"; // their own record
  if (id === "students" && role === "guardian") return "Child";
  if (id === "staff" && items.length && items.every((i) => GROUPS[i.href] === "Teaching")) return "Teachers";
  return LABEL[id];
}

function grouped<T extends Item>(items: T[], own: string, family: boolean): MenuGroup<T>[] {
  const out: MenuGroup<T>[] = [];
  for (const i of items) {
    const name = family && i.href === "/dashboard/front-desk" ? "Care" : GROUPS[i.href] ?? own; // a parent's "Pick-up and medicines"
    const g = out.find((o) => o.name === name);
    if (g) g.items.push(i); else out.push({ name, items: [i] });
  }
  const at = (g: MenuGroup<T>) => (g.name === own ? -1 : HEADINGS.indexOf(g.name));
  return out.sort((a, b) => at(a) - at(b));
}

/** ops: this person also has the Operations link, which stands in Campus. away: pages that open another product for this person. */
export function shellMenu<T extends Item>(items: T[], p: { role: NavRole; edition: Edition; types: string[]; talkOutside: boolean; ops: boolean; away?: string[] }): ShellMenu<T> {
  const talk = p.talkOutside ? items.find((i) => i.labelKey === "nav.talk") ?? null : null;
  const pages = items.filter((i) => i !== talk);
  if (pages.length <= FEW) return { few: true, pages, daily: [], sections: [], talk };

  const examOffice = !isTeacher(p.role) && p.types.some((t) => t === "exams_head" || t === "exams_deputy" || t === "exams_staff");
  const daily = dailyHrefs(p.role, p.edition, p.types, pages.map((i) => i.href)).map((h) => pages.find((i) => i.href === h)!);
  const family = p.role === "guardian";
  const sections = ORDER.flatMap((id): MenuSection<T>[] => {
    const own = pages.filter((i) => sectionOf(i, p.role, examOffice) === id);
    if (!own.length && !(id === "campus" && p.ops)) return [];
    const label = labelOf(id, p.role, own);
    // the section opens its main page: the first of its items (navFor puts it first), whichever heading that is under
    const groups = id === "records" ? [{ name: label, items: own }] : grouped(own, label, family);
    const main = own[0];
    if (main) groups.sort((a, b) => Number(b.items.includes(main)) - Number(a.items.includes(main))); // stable
    // pressing a section never leaves CampusTwin: it opens its first page that stays here, or only shows its pages
    // the second menu holds only this section's own pages (owner, 25 Dec 2026: nothing from other sections mixed in)
    return [{ id, label, first: groups.flatMap((g) => g.items).find((i) => !p.away?.includes(i.href)) ?? null, items: own, groups }];
  });
  return { few: false, pages, daily, sections, talk };
}
