import { createClient } from "@/lib/supabase/server";
import { untyped } from "@/lib/comms-db";
import type { NoticeUpload } from "@/lib/notice-files";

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
  files: NoticeUpload[];
  staff: { id: number; full_name: string; role: string; gender?: string | null } | null;
  course?: { code: string; name: string } | null;
};

type RawAnnouncement = Omit<AnnouncementRow, "staff" | "course" | "files"> & { files?: NoticeUpload[] | null; created_by: number | null; course_id: number | null };

// The live and demo databases may not have announcement.files (1061) yet: a read naming it then fails with 42703
// (no such column), so it is asked once more without it.
type Read = { data: unknown; error: { code?: string } | null };
async function withFiles(read: (files: string) => PromiseLike<Read>): Promise<Read> {
  const first = await read(", files");
  return first.error?.code === "42703" ? read("") : first;
}

// Announcements visible to the signed-in person (RLS), newest first. Announcements live in the comms schema and
// courses in acad, so the author (public.staff) and course are read separately and joined here.
export async function getAnnouncements(limit?: number): Promise<AnnouncementRow[]> {
  const supabase = await createClient();
  const rows = ((await withFiles((files) => {
    const q = untyped(supabase).schema("comms").from("announcement")
      .select(`id, title, body, scope, published_at, class_id, section_id, image_url, section_ids, created_by, course_id${files}`)
      .order("published_at", { ascending: false });
    return limit ? q.limit(limit) : q;
  })).data ?? []) as RawAnnouncement[];
  const staffIds = [...new Set(rows.map((r) => r.created_by).filter((x): x is number => x != null))];
  const courseIds = [...new Set(rows.map((r) => r.course_id).filter((x): x is number => x != null))];
  const [staffRes, courseRes] = await Promise.all([
    staffIds.length ? supabase.from("staff").select("id, full_name, role, gender").in("id", staffIds) : Promise.resolve({ data: [] }),
    courseIds.length ? untyped(supabase).schema("acad").from("course").select("id, code, name").in("id", courseIds) : Promise.resolve({ data: [] }),
  ]);
  const staff = new Map(((staffRes.data ?? []) as unknown as { id: number; full_name: string; role: string; gender: string | null }[]).map((s) => [s.id, { id: s.id, full_name: s.full_name, role: s.role, gender: s.gender }]));
  const course = new Map(((courseRes.data ?? []) as { id: number; code: string; name: string }[]).map((c) => [c.id, { code: c.code, name: c.name }]));
  return rows.map(({ created_by, course_id, ...r }) => ({
    ...r,
    files: r.files ?? [],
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
