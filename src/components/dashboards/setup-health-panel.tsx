import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { Note } from "@/ui/parts";
import { Records } from "@/components/student/record-list";

// "Setup health" for the IT coordinator (0263): what still needs setting up, from one database call.
type Health = {
  year_set: boolean;
  logins_never_used: number; logins_never_used_sample: string[];
  staff_without_allotment: number; staff_without_allotment_sample: string[];
  sections_without_class_teacher: number; sections_without_class_teacher_sample: string[];
  students_without_parent_contact: number; students_without_parent_contact_sample: string[];
  subjects_without_teacher: number; subjects_without_teacher_sample: string[];
};

export async function SetupHealthPanel() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("erp_setup_health" as never);
  if (error || !data) return null;
  const h = data as unknown as Health;
  const line = (label: string, count: unknown, names: string[] | undefined, href: string) => ({ label, n: Number(count ?? 0), names: names ?? [], href });
  const rows = [
    line("Logins never used", h.logins_never_used, h.logins_never_used_sample, "/dashboard/settings/access"),
    line("Teachers without classes", h.staff_without_allotment, h.staff_without_allotment_sample, "/dashboard/settings/teachers"),
    line("Sections without a class teacher", h.sections_without_class_teacher, h.sections_without_class_teacher_sample, "/dashboard/settings/teachers"),
    line("Students without a parent contact", h.students_without_parent_contact, h.students_without_parent_contact_sample, "/dashboard/settings/access"),
    line("Subjects without a teacher", h.subjects_without_teacher, h.subjects_without_teacher_sample, "/dashboard/settings/teachers"),
  ].filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  return (
    <div className="mb-9">
      {!h.year_set && <div className="mb-4"><Note ok={false}>No academic year is current. The office creates it on the Promotion page; if none is current, ask CampusTwin support.</Note></div>}
      <Records label="Still to set up" title="Still to set up" none="Everything is set up."
        columns={[{ label: "What", width: "34%" }, { label: "How many", width: "130px", align: "right" }, { label: "For example" }]}
        rows={rows.map((r) => ({ id: r.label, name: r.label, href: r.href, cells: [r.label, r.n.toLocaleString("en-IN"), `${r.names.slice(0, 3).join(", ")}${r.n > 3 && r.names.length ? ` and ${r.n - Math.min(3, r.names.length)} more` : ""}`] }))} />
    </div>
  );
}

// Home for the IT coordinator: setup health, then the jobs they come here to do.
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
