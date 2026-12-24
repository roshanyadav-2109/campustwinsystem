// Withdrawing from and retaking a course: what the student's and the desk's screens share.
export type CourseChanges = {
  redo: boolean; withdraw_core: boolean; repeat_fee: number | null; max_attempts: number | null; kind: string;
  add_drop_until: string | null; withdraw_until: string | null; today: string; semester_no: number | null;
  registered: { pc: number; code: string; name: string; credits: number; status: string; repeat: boolean; core: boolean; semester_no: number; reason: string | null; section: string | null }[];
  options: { pc: number; code: string; name: string; credits: number; semester_no: number; grade: string; attempts: number; this_half: boolean; in_supp: boolean }[];
};
export type ChangeRules = { redo: boolean; withdraw_core: boolean; repeat_fee: number | null; max_attempts: number | null; semester_id: number | null; kind: string | null;
  starts_on: string | null; ends_on: string | null; add_drop_until: string | null; withdraw_until: string | null };
