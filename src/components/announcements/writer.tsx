// The photo of a comment's writer, a teacher or a student, before the name.
import { StaffFace, StudentFace } from "@/ui/student-name";
import type { NoticeComment } from "@/app/dashboard/announcements/notice-actions";

export function Writer({ c }: { c: NoticeComment }) {
  if (!c.staff_id && !c.student_id) return null;
  return <span className="mr-2">{c.staff_id ? <StaffFace id={c.staff_id} name={c.name} size={24} /> : <StudentFace id={c.student_id} name={c.name} size={24} />}</span>;
}
