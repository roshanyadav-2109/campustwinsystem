// Attendance by theory, practical and tutorial, the absences a student can ask about, and the rule of a subject.
export type PartRow = { subject_id: number; component: string; held: number; attended: number; percent: number; short: boolean; needs?: number };
export type Absence = { on_date: string; period: number | null; subject_id: number | null; subject: string | null; component: string | null };
export type Correction = { id: number; student_id: number; student?: string; photo?: string | null; gender?: string | null; subject?: string | null; on_date: string; period: number | null; reason: string; status: string; decision_note: string | null; subject_id: number | null };
export type SubjectRule = { id: number; name: string; parts: string[]; count: string; minimum: number | null; partMin: Record<string, number>; byExams: boolean };
