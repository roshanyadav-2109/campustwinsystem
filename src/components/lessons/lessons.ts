// The shapes of a class's lessons and syllabus, as the database gives them (lesson_feed, syllabus_progress).
export type FeedRow = { id: number; on_date: string; period: number | null; teacher: string | null; topics: { id: number; title: string; unit: string }[]; summary: string | null;
  materials: { id: number; title: string; url: string | null; file: boolean }[]; attended: string | null; course_wide: boolean };
export type ProgressRow = { unit_id: number; unit: string; unit_seq: number; topic_id: number | null; topic: string | null; topic_seq: number | null; covered_on: string | null };
