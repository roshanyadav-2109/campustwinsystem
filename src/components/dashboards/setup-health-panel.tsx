import Link from "@/components/ui/hover-link";
import { createClient } from "@/lib/supabase/server";
import { Icon, type IconName } from "@/ui/kit";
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

// The pages an IT coordinator comes here for.
const JOBS: [string, string, IconName][] = [
  ["/dashboard/settings/access", "Logins and invites", "lock"], ["/dashboard/settings/teachers", "Staff and allotments", "users"],
  ["/dashboard/students/manage", "Student records", "student"], ["/dashboard/settings/classes", "Classes and subjects", "books"],
  ["/dashboard/calendar", "Calendar", "calendar-dots"], ["/dashboard/settings/access-log", "Access log", "clock"],
];
export function ErpLinks() {
  return (
    <nav aria-label="Setup pages" className="mb-9 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {JOBS.map(([href, title, icon]) => (
        <Link key={href} href={href} className="flex min-h-[52px] items-center gap-3 rounded-[8px] bg-panel px-[18px] text-[14px] font-semibold text-ink-900 hover:bg-[var(--k-sec2)]">
          <Icon name={icon} size={20} /><span className="min-w-0 flex-1">{title}</span><Icon name="caret-right" size={12} />
        </Link>
      ))}
    </nav>
  );
}
