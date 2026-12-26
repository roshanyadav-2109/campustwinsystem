// Interview experiences (1100): shapes and words shared by the student and office pages.
export type Experience = {
  id: number; company_id: number; company: string; role: string; rounds: string; questions: string | null; tips: string | null;
  difficulty: number; selected: boolean | null; batch: number | null; status: "pending" | "approved" | "rejected";
  mine: boolean; show_name: boolean; name: string | null; reason: string | null; can_decide: boolean; on: string;
};
export const DIFFICULTY: Record<number, string> = { 1: "Easy", 2: "Medium", 3: "Hard" };
export const EXP_STATUS: Record<Experience["status"], [tone: "ok" | "warn" | "bad", label: string]> = {
  pending: ["warn", "Being checked"], approved: ["ok", "Published"], rejected: ["bad", "Needs a change"],
};
