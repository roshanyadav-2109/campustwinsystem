// Course feedback (0982): the shapes and labels shared by the server data file and the client screens.
// Students rate each teacher of each course they are registered in, mid-semester and end-semester. Anonymous: the database
// keeps who answered apart from what was answered, and shows a teacher's scores only after the window closes and only when
// enough students answered.

export type CfbKind = "mid" | "end";
export const CFB_KIND: Record<CfbKind, string> = { mid: "Mid-semester", end: "End-semester" };
export type CfbQuestion = { k: string; prompt: string };

export type CfbMyItem = { courseId: number; staffId: number; code: string; course: string; teacher: string; done: boolean };
export type CfbMyWindow = { id: number; kind: CfbKind; closesAt: string; questions: CfbQuestion[]; items: CfbMyItem[] };
export type CfbMine = { hallTicketRule: boolean; windows: CfbMyWindow[] };

export type CfbWindow = {
  id: number; semesterId: number; kind: CfbKind; status: "draft" | "open" | "closed"; closed: boolean; opensAt: string; closesAt: string; semester: string;
  due: number; done: number; students: number; studentsDone: number;
};
export type CfbWindows = { canRun: boolean; canAll: boolean; isHod: boolean; minResponses: number; semesters: { id: number; label: string; current: boolean }[]; windows: CfbWindow[] };

export type CfbRow = {
  courseId: number; staffId: number; code: string; course: string; teacher: string; department: string | null; due: number; done: number; mine: boolean;
  shown: boolean; answers: number | null; average: number | null; byQuestion: Record<string, number> | null; commentCount: number | null;
};
export type CfbReport = {
  id: number; kind: CfbKind; status: string; closed: boolean; opensAt: string; closesAt: string; minResponses: number; canAll: boolean;
  questions: CfbQuestion[]; rows: CfbRow[]; sections: { section: string; students: number; finished: number }[];
};
export type CfbSettings = { canEdit: boolean; minResponses: number; hallTicketRule: boolean; defaultQuestions: boolean; questions: CfbQuestion[] };

export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const fmtWhen = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
