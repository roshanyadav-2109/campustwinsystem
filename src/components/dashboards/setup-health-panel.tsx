import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { StatCard } from "@/components/dashboards/parts";

// "Setup health" for the ERP coordinator (0263): what still needs setting up, from one database call.
type Health = {
  year_set: boolean;
  logins_never_used: number; logins_never_used_sample: string[];
  staff_without_allotment: number; staff_without_allotment_sample: string[];
  sections_without_class_teacher: number; sections_without_class_teacher_sample: string[];
  students_without_parent_contact: number; students_without_parent_contact_sample: string[];
  subjects_without_teacher: number; subjects_without_teacher_sample: string[];
};

const few = (xs: string[] | undefined, n: number) => (n > 0 && xs?.length ? `${xs.slice(0, 3).join(", ")}${n > 3 ? ` and ${n - 3} more` : ""}` : "all set");

export async function SetupHealthPanel() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("erp_setup_health" as never);
  if (error || !data) return null;
  const h = data as unknown as Health;
  const n = (v: unknown) => Number(v ?? 0);
  return (
    <section className="mb-6" aria-label="Setup health">
      <div className="mb-2.5 text-[13px] font-semibold text-ink-900">Setup health</div>
      {!h.year_set && <p className="mb-3 text-[13px] text-down">No academic year is current. The office creates it on the Promotion page; if none is current, ask CampusTwin support.</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Logins never used" value={n(h.logins_never_used)} sub={few(h.logins_never_used_sample, n(h.logins_never_used))} tone={n(h.logins_never_used) ? "watch" : "ink"} href="/dashboard/settings/access" />
        <StatCard label="Teachers without classes" value={n(h.staff_without_allotment)} sub={few(h.staff_without_allotment_sample, n(h.staff_without_allotment))} tone={n(h.staff_without_allotment) ? "watch" : "ink"} href="/dashboard/settings/teachers" />
        <StatCard label="Sections without a class teacher" value={n(h.sections_without_class_teacher)} sub={few(h.sections_without_class_teacher_sample, n(h.sections_without_class_teacher))} tone={n(h.sections_without_class_teacher) ? "watch" : "ink"} href="/dashboard/settings/teachers" />
        <StatCard label="Students without a parent contact" value={n(h.students_without_parent_contact)} sub={few(h.students_without_parent_contact_sample, n(h.students_without_parent_contact))} tone={n(h.students_without_parent_contact) ? "watch" : "ink"} href="/dashboard/settings/access" />
        <StatCard label="Subjects without a teacher" value={n(h.subjects_without_teacher)} sub={few(h.subjects_without_teacher_sample, n(h.subjects_without_teacher))} tone={n(h.subjects_without_teacher) ? "watch" : "ink"} href="/dashboard/settings/teachers" />
      </div>
    </section>
  );
}

// Home for the ERP coordinator: setup health, then the jobs they come here to do.
export function ErpLinks() {
  const links: [string, string, string][] = [
    ["/dashboard/settings/access", "Logins and invites", "Give and remove access for staff, students and parents"],
    ["/dashboard/settings/teachers", "Staff and allotments", "Add or import staff, set roles, assign classes and class teachers"],
    ["/dashboard/students/manage", "Student records", "Add students and parents, or import them from Excel"],
    ["/dashboard/settings/classes", "Classes and subjects", "Classes, sections and the subjects each class studies"],
    ["/dashboard/calendar", "Calendar", "The year's holidays and events"],
    ["/dashboard/settings/access-log", "Access log", "Who signed in and what changed"],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {links.map(([href, title, sub]) => (
        <Link key={href} href={href} className="rounded-sm border border-hair bg-surface p-4 transition-colors hover:border-[#B4D6FA] hover:bg-[#F5F9FE]">
          <div className="text-[14px] font-semibold text-ink-900">{title}</div>
          <div className="mt-1 hidden text-[13px] text-ink-700 sm:block">{sub}</div>
        </Link>
      ))}
    </div>
  );
}
