import { createClient } from "@/lib/supabase/server";
import { untyped } from "@/lib/comms-db";

export type AnnouncementRow = {
  id: number;
  title: string;
  body: string;
  scope: "school" | "class" | "section";
  published_at: string;
  class_id: number | null;
  section_id: number | null;
  section_ids: number[] | null;
  image_url: string | null;
  staff: { full_name: string; role: string } | null;
  course?: { code: string; name: string } | null;
};

type RawAnnouncement = Omit<AnnouncementRow, "staff" | "course"> & { created_by: number | null; course_id: number | null };

// Announcements visible to the signed-in person (RLS), newest first. Announcements live in the comms schema and
// courses in acad, so the author (public.staff) and course are read separately and joined here.
export async function getAnnouncements(limit?: number): Promise<AnnouncementRow[]> {
  const supabase = await createClient();
  let q = untyped(supabase).schema("comms").from("announcement")
    .select("id, title, body, scope, published_at, class_id, section_id, image_url, section_ids, created_by, course_id")
    .order("published_at", { ascending: false });
  if (limit) q = q.limit(limit);
  const rows = ((await q).data ?? []) as RawAnnouncement[];
  const staffIds = [...new Set(rows.map((r) => r.created_by).filter((x): x is number => x != null))];
  const courseIds = [...new Set(rows.map((r) => r.course_id).filter((x): x is number => x != null))];
  const [staffRes, courseRes] = await Promise.all([
    staffIds.length ? supabase.from("staff").select("id, full_name, role").in("id", staffIds) : Promise.resolve({ data: [] }),
    courseIds.length ? untyped(supabase).schema("acad").from("course").select("id, code, name").in("id", courseIds) : Promise.resolve({ data: [] }),
  ]);
  const staff = new Map(((staffRes.data ?? []) as { id: number; full_name: string; role: string }[]).map((s) => [s.id, { full_name: s.full_name, role: s.role }]));
  const course = new Map(((courseRes.data ?? []) as { id: number; code: string; name: string }[]).map((c) => [c.id, { code: c.code, name: c.name }]));
  return rows.map(({ created_by, course_id, ...r }) => ({
    ...r,
    staff: (created_by != null ? staff.get(created_by) : undefined) ?? null,
    course: (course_id != null ? course.get(course_id) : undefined) ?? null,
  }));
}

// "VIII-A" style labels for the sections an announcement names.
export async function getSectionLabels(ids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (!ids.length) return map;
  const supabase = await createClient();
  const { data } = await supabase.from("section").select("id, name, class:class_id(name)").in("id", [...new Set(ids)]);
  for (const s of data ?? []) {
    const cls = (s.class as unknown as { name: string } | null)?.name;
    map.set(s.id, cls ? `${cls}-${s.name}` : s.name);
  }
  return map;
}
