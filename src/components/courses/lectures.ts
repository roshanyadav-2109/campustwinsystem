// What the lecture attendance pages read. The register is teacher/lecture-marker, the student's own page student/attendance.
export type AttRow = { student_id: number; student_name: string; subject_id: number; subject: string; held: number; attended: number; percent: number; short: boolean; condoned: boolean; needs?: number; why?: string | null };
export type SubjectParts = { id: number; name: string; parts?: string[] };
export type Batch = { label: string; ids: number[] };
