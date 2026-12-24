// The student's waiting lists and outside credits (0470), as read by the page.
export type MyWait = { id: number; programme_course_id: number; code: string; name: string; place: number | null; waiting: number; status: string; note: string | null };
export type MyExternal = { id: number; platform: string; course_name: string; provider: string | null; credits: number; grade: string | null; completed_on: string; status: string; note: string | null; has_file: boolean };
export type CreditSummary = { earned: number; external: number; total: number; cgpa: number | null } | null;

// registered outside courses not yet reported (0870): a report can be linked to one
export type ReportableOutside = { id: number; platform: string; course_name: string; provider: string | null; course_code: string | null; credits: number | null };
