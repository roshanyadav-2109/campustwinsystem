// What the clubs functions (1147) give back.
export type Named = { id: number; name: string };
export type ClubRow = { id: number; name: string; meets: string | null; teachers: string[]; teacher_ids?: number[]; members: number; closed: boolean; runs: boolean; waiting: number | null;
  state: string | null; title: string | null; stay: boolean; kids: { name: string; title: string | null }[] | null; open: boolean | null };
export type Proposal = { id: number; name: string; purpose: string; state: "asked" | "accepted" | "refused"; reason: string | null; teacher_id: number | null; teacher: string | null; student: string | null; student_id?: number | null; cls: string | null };
export type ClubList = { can_add: boolean; can_propose: boolean; higher_ed: boolean; staff: boolean; student: boolean; clubs: ClubRow[]; proposals: Proposal[]; teachers: Named[] | null };

export type Member = { id: number; student_id?: number; name: string; cls: string | null; title: string | null };
export type Request = { id: number; student_id?: number; name: string; cls: string | null; asked: string };
export type Meeting = { id: number; date: string; time: string | null; place: string | null; topic: string; taken: boolean; present: number | null; total: number | null; came: { student_id?: number; name: string; present: boolean }[] | null };
export type Post = { id: number; body: string; at: string; by: string | null; by_staff?: number | null; by_student?: number | null; can_remove: boolean };
export type ClubEvent = { id: number; title: string; date: string };
export type Club = {
  id: number; name: string; about: string | null; meets: string | null; closed: boolean; as: "runs" | "manager" | "staff" | "member" | "student" | "parent"; higher_ed: boolean;
  staff: Named[] | null; join_open: boolean; seats: number | null; members_count: number; can_manage: boolean; can_write: boolean; teachers: Named[];
  for_classes: number[]; for_programmes: number[]; for_years: number[]; who: { classes: string[]; programmes: string[]; years: number[] };
  choices: { classes: Named[]; programmes: Named[]; years: number[] } | null;
  my: { state: string | null; reason: string | null; title: string | null; stay: boolean; can_ask: boolean; full: boolean } | null;
  kids: { name: string; title: string | null }[] | null; members: Member[] | null; requests: Request[] | null; not_stayed: number | null;
  meetings: Meeting[] | null; posts: Post[] | null; events: ClubEvent[]; pick_events: ClubEvent[] | null; years: Named[] | null;
};
export type Picker = { higher_ed: boolean; choices: Named[]; free: number | null; students: { id: number; name: string; cls: string | null }[] };
export type Register = { id: number; name: string; class_label: string | null; present: boolean | null };
export type Report = { name: string; year: string; teachers: string[]; members: { name: string; cls: string | null; title: string | null; state: string; came: number; held: number }[];
  meetings: { date: string; topic: string; present: number; total: number }[]; average: number | null; events: { date: string; title: string }[] };
