// Semester registration: what the student's and the desk's screens share.
export type MyReg = { status: "open" | "held" | "registered" | "approved"; holds: string[]; late: boolean; late_fine: number | null; fine_charged?: boolean; registered_at: string | null; approved_at: string | null; semester_no: number;
  opens: string | null; closes: string | null; late_until: string | null; fine: number | null; add_drop_until: string | null; blockers: string[] | null; approved_by: string | null };
export type SectionCount = { section_id: number; section: string; total: number; open: number; held: number; registered: number; approved: number };
