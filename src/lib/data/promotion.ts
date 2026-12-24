import { createClient } from "@/lib/supabase/server";

export type PromClass = { id: number; name: string; level: number; students: number; promoted: number };
export type PromRow = {
  id: number; name: string; roll: number | null; sectionId: number; sectionName: string;
  status: string; outcome: string | null; toSectionId: number | null;
};
export type SectionOpt = { id: number; name: string };

// Classes in the source year with pupil counts + how many already promoted.
export async function getPromotableClasses(fromYear: number, toYear: number): Promise<PromClass[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("promotable_classes", { p_from_year: fromYear, p_to_year: toYear });
  return ((data ?? []) as Array<{ class_id: number; class_name: string; class_level: number; students: number; promoted: number }>)
    .map((r) => ({ id: r.class_id, name: r.class_name, level: r.class_level, students: Number(r.students), promoted: Number(r.promoted) }));
}

// One class's roster for the source year, with any existing decision.
export async function getPromotionRoster(fromYear: number, toYear: number, classId: number): Promise<PromRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("promotion_roster", { p_from_year: fromYear, p_to_year: toYear, p_class: classId });
  return ((data ?? []) as Array<{ student_id: number; full_name: string; roll_no: number; section_id: number; section_name: string; status: string; outcome: string | null; to_section_id: number | null }>)
    .map((r) => ({ id: r.student_id, name: r.full_name, roll: r.roll_no, sectionId: r.section_id, sectionName: r.section_name, status: r.status, outcome: r.outcome, toSectionId: r.to_section_id }));
}

// Sections of a class by LEVEL (used to list the target class's sections).
export async function getSectionsByLevel(level: number): Promise<{ level: number; className: string; sections: SectionOpt[] } | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("class")
    .select("name, level, section(id, name)")
    .eq("level", level)
    .maybeSingle();
  if (!data) return null;
  const sections = ((data.section ?? []) as Array<{ id: number; name: string }>)
    .map((s) => ({ id: s.id, name: s.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { level: data.level, className: data.name, sections };
}

export type PromSummaryRow = {
  classId: number; className: string; level: number;
  promoted: number; retained: number; transferred: number; graduated: number; total: number;
};

// Per-class promotion summary for a target year (RLS-scoped by promotion_read).
export async function getPromotionSummary(toYear: number): Promise<PromSummaryRow[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("promotion_summary", { p_to_year: toYear });
  return ((data ?? []) as Array<{ class_id: number; class_name: string; class_level: number; promoted: number; retained: number; transferred: number; graduated: number; total: number }>)
    .map((r) => ({ classId: r.class_id, className: r.class_name, level: r.class_level, promoted: Number(r.promoted), retained: Number(r.retained), transferred: Number(r.transferred), graduated: Number(r.graduated), total: Number(r.total) }));
}

// The two years for a promotion: the current year → the next chronological year.
export async function getPromotionYears() {
  const supabase = await createClient();
  const { data } = await supabase.from("academic_year").select("id, name, is_current, start_date").order("start_date", { ascending: true });
  const years = (data ?? []) as Array<{ id: number; name: string; is_current: boolean; start_date: string }>;
  const fromIdx = years.findIndex((y) => y.is_current);
  const from = fromIdx >= 0 ? years[fromIdx] : years[years.length - 1];
  const to = years.find((y) => y.start_date > (from?.start_date ?? "")) ?? null;
  return { from: from ?? null, to, all: years };
}

// Sections of one class (by id: colleges can have two programme years on the same level number).
export async function getSectionsOfClass(classId: number): Promise<SectionOpt[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("section").select("id, name").eq("class_id", classId);
  return ((data ?? []) as SectionOpt[]).sort((a, b) => a.name.localeCompare(b.name));
}

// Where a class's students go next year. Schools: the class one level up. Colleges and universities: the next
// programme year of the same programme; none for a final programme year (those students finish through Graduation).
export async function getNextClassSections(classId: number, higherEd: boolean): Promise<{ sections: SectionOpt[]; finalYear: boolean }> {
  const supabase = await createClient();
  const { data: c } = await supabase.from("class").select("level, programme_id, year_no").eq("id", classId).maybeSingle();
  const cls = c as { level: number; programme_id: number | null; year_no: number | null } | null;
  if (!cls) return { sections: [], finalYear: false };
  if (higherEd && cls.programme_id && cls.year_no) {
    const { data: next } = await supabase.from("class" as never).select("id").eq("programme_id" as never, cls.programme_id as never).eq("year_no" as never, (cls.year_no + 1) as never).limit(1).maybeSingle();
    const id = (next as { id: number } | null)?.id;
    return id ? { sections: await getSectionsOfClass(id), finalYear: false } : { sections: [], finalYear: true };
  }
  const up = await getSectionsByLevel(cls.level + 1);
  return { sections: up?.sections ?? [], finalYear: false };
}

export type YearSwitchCheck = {
  state: "ready" | "no_next_year" | "no_current_year";
  from?: { id: number; name: string; start_date?: string; end_date?: string };
  to?: { id: number; name: string; start_date: string; end_date: string };
  blocks?: string[]; warnings?: string[];
  last_switch?: { id: number; switched_at: string; by: string | null; undone_at: string | null; from: string; to: string } | null;
  facts?: {
    higher_ed: boolean;
    promotion: { students: number; pending: number; final_year_pending: number; classes: { class: string; pending: number }[] };
    results: { assessments: number; sessions: number; course_results: number };
    fees: { structure_rows: number; structure_last_year: number; open_bills: number; open_amount: number | null };
    setup: { sections: number; enrolled: number; timetable_sections: number; allotments: number; allotments_last_year: number;
      transport: number; transport_last_year: number; concessions: number; concessions_last_year: number };
    semesters: { next_year: { id: number; kind: string; starts_on: string }[]; this_year: { id: number; kind: string; starts_on: string }[] } | null;
  };
};

// The "Start the new year" checklist (0802), one read. Null for people who can't start the year.
export async function getYearSwitchCheck(): Promise<YearSwitchCheck | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("year_switch_check" as never);
  if (error || !data) return null;
  return data as unknown as YearSwitchCheck;
}
