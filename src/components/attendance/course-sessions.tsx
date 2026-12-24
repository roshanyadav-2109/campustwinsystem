// Per course: the student's percentage next to the class average, and every lecture or period with the topic taught (migration 0995).
export type SessionCourse = { subject_id: number; subject: string; held: number; attended: number; pct: number | null; class_pct: number | null; class_n: number | null };
export type SessionRow = { subject_id: number; on_date: string; period: number | null; status: string; part: string | null; start: string | null; end: string | null; topic: string | null; summary: string | null };
export type CourseSessionsData = { courses: SessionCourse[]; sessions: SessionRow[]; from?: string; to?: string };
