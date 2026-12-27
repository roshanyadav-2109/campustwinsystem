// Shapes returned by the project functions (0980). The database builds them as JSON for the person asking.

export type Criterion = { label: string; max: number };

export type HomeOffering = {
  id: number; title: string; course: string; credits: number; semester: string; starts_on: string; ends_on: string; department: string | null;
  status: "open" | "closed"; coordinator: string | null; coordinator_id?: number | null; groups: number; role: "manager" | "guide" | "panel" | "reader" | "student"; my_group: number | null;
};
export type ProjectHome = {
  on: boolean; staff?: boolean; student?: boolean; export?: boolean; offerings?: HomeOffering[];
  create?: { courses: { id: number; label: string; kind: string; department_id: number | null }[]; semesters: { id: number; label: string; current: boolean }[];
    departments: { id: number; name: string }[]; any_department: boolean } | null;
};

export type Settings = {
  min_size: number; max_size: number; formation: "students" | "hod"; topics: "propose" | "pick" | "both"; pref_count: number; guide_capacity: number;
  groups_by: string | null; topics_by: string | null; prefs_by: string | null; similarity_limit: number; log_on: boolean; section_ids: number[];
};
export type GroupRow = {
  id: number; name: string; title: string | null; domain: string | null; topic_state: "none" | "proposed" | "approved" | "returned"; industry: boolean; company: string | null;
  guide: string | null; guide_id: number | null; guide_state: "none" | "proposed" | "confirmed"; co_guide: string | null; co_guide_id?: number | null;
  external_guide: string | null; external_org?: string | null;
  leader: string | null; size: number; status: string; mine: boolean;
  members: { id: number; name: string; adm: string; leader: boolean }[] | null; prefs: string[] | null; similarity: number | null; late: number | null;
};
export type ReviewRow = {
  id: number; seq: number; name: string; kind: "review" | "viva"; held_on: string | null; submit_kind: string | null; submit_by: string | null;
  criteria: Criterion[]; max_marks: number; assessment_type_id: number | null; assessment_type: string | null; sent_at: string | null; released_at: string | null;
  marks: number; unsent: boolean;
  slots?: { group_id: number; at: string | null; venue: string | null; panel: number[]; examiner: string | null; examiner_org: string | null }[] | null;
};
export type Counts = {
  eligible: number; without_group: number; groups: number; too_small: number; topics_pending: number; no_topic: number; without_guide: number;
  guides_unconfirmed: number; reviews_pending: number; late_files: number; missing_files: number; over_similarity: number; requests: number;
};
export type Offering = {
  id: number; title: string; status: "open" | "closed";
  course: { id: number; code: string; name: string; credits: number; kind: string };
  semester: { id: number; kind: string; starts_on: string; ends_on: string; year: string };
  department: { id: number; name: string } | null; coordinator: { id: number; name: string } | null; settings: Settings;
  me: { manager: boolean; hod: boolean; guide: boolean; reader: boolean; staff_id: number | null; student_id: number | null; my_group: number | null; eligible: boolean; requested: number[] | null };
  groups: GroupRow[];
  guides: { id: number; name: string; capacity: number; load: number; first_choice: number }[];
  topics: { id: number; title: string; abstract: string | null; domain: string | null; by: string | null; by_id: number | null; taken: boolean }[];
  reviews: ReviewRow[];
  counts: Counts | null;
  without_group?: { id: number; name: string; adm: string }[];
  requests?: { group_id: number; student_id: number; name: string; adm: string }[];
  staff?: { id: number; name: string }[];
  assessment_types?: { id: number; name: string; part: string | null }[];
  sections?: { id: number; label: string }[];
};

export type GroupMark = { student_id: number; scores: number[] | null; total: number | null; absent: boolean; remark: string | null; by: string | null; at: string };
export type GroupReview = {
  id: number; seq: number; name: string; kind: "review" | "viva"; held_on: string | null; submit_kind: string | null; submit_by: string | null;
  criteria: Criterion[]; max_marks: number; released: boolean; can_mark: boolean;
  slot: { at: string | null; venue: string | null; examiner: string | null; examiner_org: string | null; panel: string[] } | null;
  marks: GroupMark[];
};
export type Group = {
  id: number; offering_id: number; offering: string; name: string; title: string | null; abstract: string | null; domain: string | null;
  topic_id: number | null; topic_state: "none" | "proposed" | "approved" | "returned"; topic_note: string | null; industry: boolean; company: string | null;
  guide: { id: number; name: string; state: "proposed" | "confirmed" } | null; co_guide: { id: number; name: string } | null;
  external_guide: string | null; external_org: string | null;
  similarity: number | null; similarity_limit: number; similarity_file_id: number | null; similarity_by: string | null; similarity_by_id?: number | null; similarity_at: string | null;
  closed_at: string | null; status: string; offering_status: "open" | "closed";
  settings: { min_size: number; max_size: number; topics: "propose" | "pick" | "both"; pref_count: number; groups_by: string | null; topics_by: string | null;
    prefs_by: string | null; log_on: boolean; formation: "students" | "hod" };
  me: { manager: boolean; hod: boolean; guide: boolean; panel: boolean; member: boolean; leader: boolean; student_id: number | null; staff_id: number | null };
  members: { id: number; name: string; adm: string; leader: boolean; state: "member" | "requested" }[];
  prefs: { rank: number; id: number; name: string }[];
  guides: { id: number; name: string }[];
  topics: { id: number; title: string; domain: string | null; by: string | null }[];
  files: { id: number; kind: string; name: string; size: number | null; at: string; late: boolean; review: string | null; by: string | null; by_staff?: number | null; by_student?: number | null; mine: boolean }[];
  logs: { id: number; student: string; student_id: number; week_of: string; done: string; next: string | null; comment: string | null; comment_by: string | null; comment_by_id?: number | null; comment_at: string | null }[];
  reviews: GroupReview[];
  free?: { id: number; name: string; adm: string }[];
};

export const FILE_KIND: Record<string, string> = { synopsis: "Synopsis", report: "Report", presentation: "Presentation", similarity: "Similarity report", other: "Other" };
export const TOPIC_STATE: Record<string, string> = { none: "No topic yet", proposed: "Waiting for approval", approved: "Approved", returned: "Sent back" };
