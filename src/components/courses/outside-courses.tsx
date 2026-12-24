// Outside courses (SWAYAM, NPTEL, MOOCs) at course registration (0870), colleges and universities only: what the screens share.
import type { OutsideRule } from "@/app/dashboard/courses/outside-actions";

export type OutsideBoardRow = { id: number; student_id: number; student_name: string; admission_no: string; platform: string; course_name: string; course_code: string | null;
  credits: number | null; required: boolean; report: string | null; created_at: string };
export type MyOutsideRow = { id: number; outside_course_id: number | null; semester_id: number; platform: string; course_name: string; provider: string | null; course_code: string | null;
  link: string | null; credits: number | null; required: boolean; report: string | null };
export type MyOutside = { rule: OutsideRule; open: boolean;
  list: { id: number; platform: string; course_name: string; provider: string | null; course_code: string | null; link: string | null; credits: number | null }[]; mine: MyOutsideRow[] };
