"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { choicesUsed, type NoticeChoices } from "@/lib/notice-types";
import { saveNoticeChoices } from "./notice-actions";

// Course announcements (colleges and universities): to the students registered for one course this semester.
type R = { ok: true; message: string } | { ok: false; error: string };
const clean = (e: { message: string; code?: string } | null, f: string) => (e && (e.code === "P0001" || (e.message.length < 160 && !/violates|function|relation|column/.test(e.message))) ? e.message : `${f} Try again; if it keeps failing, ask your office (see Who to contact).`);

export async function postCourseAnnouncement(courseId: number, semesterId: number, title: string, body: string, sectionIds?: number[], choices?: NoticeChoices): Promise<R> {
  if (title.trim().length < 3 || title.trim().length > 200) return { ok: false, error: "Give a title (3 to 200 characters)." };
  if (!body.trim() || body.length > 5000) return { ok: false, error: "Write the announcement (up to 5000 characters)." };
  const supabase = await createClient();
  const { data: newId, error } = await supabase.rpc("post_course_announcement" as never, { p_course: courseId, p_semester: semesterId, p_title: title.trim(), p_body: body.trim(), p_section_ids: sectionIds?.length ? [...new Set(sectionIds.filter((n) => Number.isInteger(n) && n > 0))] : null } as never);
  if (error) return { ok: false, error: clean(error, "Could not post it.") };
  revalidatePath("/dashboard/announcements");
  if (choices && choicesUsed(choices) && newId) {
    const r = await saveNoticeChoices(Number(newId), choices);
    if (!r.ok) return { ok: false, error: `Posted, but the extras were not saved: ${r.error}` };
  }
  return { ok: true, message: "Posted. The course's students are told." };
}

export async function setCourseAnnounceParents(on: boolean): Promise<R> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_course_announce_parents" as never, { p_on: on } as never);
  if (error) return { ok: false, error: clean(error, "Could not save. Check what you entered and try again; if it keeps failing, ask your office (see Who to contact).") };
  revalidatePath("/dashboard/announcements");
  return { ok: true, message: on ? "Parents also get course announcements." : "Course announcements go to students only." };
}
