// Labels and lists for hiring, onboarding, appraisal, promotion files and training.
// Values are what the database stores.

export const STAGES = [
  ["applied", "Applied"], ["screening", "Screening"], ["shortlisted", "Shortlisted"], ["interview", "Interview"],
  ["selected", "Selected"], ["offered", "Offered"], ["hired", "Hired"], ["rejected", "Rejected"], ["withdrawn", "Withdrawn"],
] as const;
export const STAGE_LABEL: Record<string, string> = Object.fromEntries(STAGES);
export const STAGE_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = {
  applied: "off", screening: "warn", shortlisted: "warn", interview: "warn", selected: "ok", offered: "ok", hired: "ok", rejected: "bad", withdrawn: "off",
};

export const OPENING_STATUS: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed" };
export const REQ_STATUS: Record<string, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" };
export const INTERVIEW_KINDS = [["interview", "Interview"], ["demo_lecture", "Demo lecture"], ["written_test", "Written test"], ["hr_round", "HR round"]] as const;
export const INTERVIEW_MODES = [["in_person", "In person"], ["online", "Online"], ["phone", "Phone"]] as const;
export const RECOMMENDATIONS = [["strong_yes", "Strong yes"], ["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"]] as const;
export const REC_LABEL: Record<string, string> = Object.fromEntries(RECOMMENDATIONS);
export const SOURCES = [["referral", "Referral"], ["walk_in", "Walk-in"], ["agency", "Agency"], ["other", "Other"]] as const;

export const TASK_ROLES = [["employee", "The staff member"], ["manager", "Their manager"], ["hr", "HR"], ["it", "IT"], ["admin", "Administration"], ["accounts", "Accounts"]] as const;
export const ROLE_LABEL: Record<string, string> = Object.fromEntries(TASK_ROLES);

export const CYCLE_STAGES = [["goals", "Setting goals"], ["self", "Self review"], ["manager", "Manager review"], ["calibration", "Calibration"], ["closed", "Closed"]] as const;
export const CYCLE_LABEL: Record<string, string> = Object.fromEntries(CYCLE_STAGES);
export const DEFAULT_RATING_LABELS = ["Needs improvement", "Partly meets expectations", "Meets expectations", "Exceeds expectations", "Outstanding"];
export const ratingLabel = (labels: string[] | null | undefined, v: number | null | undefined) =>
  v == null ? "" : (labels?.[Math.round(v) - 1] ?? "");

export const PROMO_STATUS: Record<string, string> = {
  draft: "Draft", submitted: "Submitted", committee: "With the committee", recommended: "Recommended", approved: "Approved", rejected: "Not approved", withdrawn: "Withdrawn",
};
export const PROMO_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = {
  draft: "off", submitted: "warn", committee: "warn", recommended: "ok", approved: "ok", rejected: "bad", withdrawn: "off",
};

export const TRAINING_KINDS = [
  ["fdp", "Faculty development programme"], ["workshop", "Workshop"], ["conference", "Conference"], ["seminar", "Seminar"],
  ["course", "Course"], ["orientation", "Orientation"], ["refresher", "Refresher course"], ["other", "Other"],
] as const;
export const TRAINING_LABEL: Record<string, string> = Object.fromEntries(TRAINING_KINDS);

// Resume and certificate files.
export const RESUME_TYPES = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
export const RESUME_MAX = 3 * 1024 * 1024;
export const EVIDENCE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
export const EVIDENCE_MAX = 10 * 1024 * 1024;

const EXT: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
export const extFor = (type: string) => EXT[type] ?? "bin";

// hr/<org>/recruit/<random>.<ext>: resumes live apart from employee files.
export const resumeKey = (org: string, type: string) => `hr/${org}/recruit/${crypto.randomUUID()}.${extFor(type)}`;
export const promoKey = (org: string, caseId: number, type: string) => `hr/${org}/promo/${caseId}/${crypto.randomUUID()}.${extFor(type)}`;
export const promoKeyBelongs = (key: string, org: string, caseId: number) => /^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,399}$/.test(key) && !key.split("/").some((p) => p === "" || p === "." || p === "..") && key.startsWith(`hr/${org}/promo/${caseId}/`);

// What a resume really is, from its first bytes (not just what the browser says).
export function sniffResume(b: Uint8Array): string | null {
  const s = (i: number) => b[i];
  if (b.length > 4 && s(0) === 0x25 && s(1) === 0x50 && s(2) === 0x44 && s(3) === 0x46) return "application/pdf";
  if (b.length > 4 && s(0) === 0x50 && s(1) === 0x4b && s(2) === 0x03 && s(3) === 0x04) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (b.length > 8 && s(0) === 0xd0 && s(1) === 0xcf && s(2) === 0x11 && s(3) === 0xe0) return "application/msword";
  return null;
}

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
