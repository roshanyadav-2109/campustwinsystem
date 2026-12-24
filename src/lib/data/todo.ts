import { seesMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { exam } from "@/lib/exam-db";
import { getCurrentYear, type Session } from "@/lib/session";
import { todayIST } from "@/components/fees/shared";
import { moduleOn } from "@/core/routes";
import { canOpen } from "@/lib/nav";
import { linkdHidden } from "@/lib/linkd-menu";

// What is waiting for the office or the principal today. Each item is a count
// plus where to go; items with nothing waiting are left out.
export type TodoItem = { key: string; count: number; href: string };

export async function getTodo(session: Session): Promise<TodoItem[]> {
  const year = await getCurrentYear();
  if (!year) return [];
  const supabase = await createClient();
  const mods = session.school.modules;
  const today = todayIST();
  const sunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0;

  // Each role gets its own list: at schools the principal follows attendance and marks, the office follows
  // enquiries, dues and letters (0249 split). Both decide staff leave and answer Desk requests (every edition).
  const ROLE_KEYS: Record<string, string[]> = { principal: ["attendance", "marks", "staffLeave", "desk"], office: ["enquiries", "overdue", "letters", "staffLeave", "desk"] };
  // Colleges: the head follows attendance, admissions and dues; the office records, admissions, dues and letters.
  // Marks there belong to the exam section (Controller of Examinations), so neither list carries them.
  const HE_KEYS: Record<string, string[]> = { principal: ["attendance", "enquiries", "overdue", "staffLeave", "desk"], office: ["enquiries", "overdue", "letters", "staffLeave", "desk"] };
  const mine = (session.school.higherEd ? HE_KEYS : ROLE_KEYS)[session.navRole];
  const wants = (k: string) => !mine || mine.includes(k);
  // Desk requests only where the link is on here (the menu already asked; kept a minute, so no extra read)
  const deskOn = wants("desk") && !(await linkdHidden(session, supabase as never)).includes("/dashboard/requests");

  const [sections, marked, holiday, draft, counts] = await Promise.all([
    supabase.from("section").select("id", { count: "exact", head: true }),
    supabase.rpc("sections_marked_on" as never, { p_date: today } as never),
    supabase.from("event").select("id, class_id, section_id").eq("event_type", "holiday").lte("start_date", today).gte("end_date", today),
    exam(supabase).from("assessment").select("id", { count: "exact", head: true }).eq("academic_year_id", year.id).eq("is_published", false),
    // enquiries, overdue bills, fee letters, staff leave and Desk requests in one read (0790); RLS as on the pages
    supabase.rpc("home_todo_counts" as never, {
      p_year: year.id, p_today: today,
      p_enquiries: false,
      p_overdue: wants("overdue") && seesMoney(session) && moduleOn("fees", mods),
      p_letters: wants("letters") && moduleOn("fees", mods) && !!session.school.higherEd && session.staffRole === "office",
      p_staff_leave: wants("staffLeave") && !!session.isAdminScope && moduleOn("hr", mods),
      p_desk: deskOn,
    } as never),
  ]);
  const c = (counts.data ?? {}) as Record<string, number | null>;

  // Attendance: only on a working day that is not a whole-school holiday.
  const wholeHoliday = ((holiday.data ?? []) as { class_id: number | null; section_id: number | null }[]).some((e) => !e.class_id && !e.section_id);
  const markedSections = Number(marked.data ?? 0);
  const unmarked = sunday || wholeHoliday ? 0 : Math.max(0, (sections.count ?? 0) - markedSections);

  const items: TodoItem[] = [
    { key: "attendance", count: unmarked, href: "/dashboard/attendance" },
    { key: "marks", count: draft.count ?? 0, href: "/dashboard/marks" },
    { key: "enquiries", count: Number(c.enquiries ?? 0), href: "/dashboard/admissions" },
    { key: "overdue", count: Number(c.overdue ?? 0), href: "/dashboard/fees?view=dues" },
    { key: "letters", count: Number(c.letters ?? 0), href: "/dashboard/fees?view=letters" },
    { key: "staffLeave", count: Number(c.staff_leave ?? 0), href: "/dashboard/hr?view=requests&status=pending" },
    { key: "desk", count: Number(c.desk ?? 0), href: "/dashboard/requests" },
  ];
  // Only work this person can open.
  return items.filter((i) => wants(i.key) && i.count > 0 && canOpen(session.navRole, i.href.split("?")[0], mods, session.school.edition, session.accessTypes));
}
