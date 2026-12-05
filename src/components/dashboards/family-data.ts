// Reads for the student and parent homes (server only). Every read goes through the signed-in person's own
// client, so row security keeps a parent to their own children and a student to themselves.
import { createClient } from "@/lib/supabase/server";
import { exam } from "@/lib/exam-db";
import { getStudentAttendance } from "@/lib/data/attendance";
import { getAnnouncements } from "@/lib/data/announcements";
import type { TransportCardLabels } from "@/components/transport/transport-card";
import type { TFunction } from "@/i18n/translate";

export type DayStatus = "present" | "absent" | "late" | "leave" | "holiday";
export type DayMark = { date: string; status: DayStatus };
export type SubjectMark = { key: string; subject: string; code: string; pct: number; prev?: number | null }; // prev: same subject in the exam before
export type FamilyExtras = {
  attPct: number | null; attPresent: number; attTotal: number;
  days: DayMark[];
  exam: string | null; marks: SubjectMark[]; avg: number | null; band: string | null;
  prevExam: string | null; prevAvg: number | null; // the exam before the latest (Twin insight)
};
export type EventItem = { id: number; title: string; type: string | null; date: string };
// A notice can carry files and links (owner, 5 Dec): documents, more pictures, web links and videos. `files` is optional
// until the announcements backend stores them; the design page shows it with sample data.
export type NoticeFile = { kind: "pdf" | "word" | "excel" | "powerpoint" | "gdoc" | "gsheet" | "gslide" | "image" | "link" | "video"; name: string; url: string; size?: string; site?: string };
export type NoticeItem = { id: number; title: string; body: string; date: string; imageUrl: string | null; files?: NoticeFile[]; by?: { name: string; position?: string | null } | null };

// CBSE-style band for an average percent (the bands the marks views use).
function bandFor(pct: number): string {
  return pct >= 91 ? "A1" : pct >= 81 ? "A2" : pct >= 71 ? "B1" : pct >= 61 ? "B2" : pct >= 51 ? "C1" : pct >= 41 ? "C2" : pct >= 33 ? "D" : "E";
}

type TrendRow = { subject_id: number; subject_name: string; subject_code: string; assessment_name: string; assessed_on: string; percent: number; band: string | null; academic_year_id: number };

/** Attendance this year (last 30 marked days) and the latest exam's marks by subject, for one student. */
export async function getFamilyExtras(studentId: number, yearId: number | null): Promise<FamilyExtras> {
  const supabase = await createClient();
  const [att, { data: trend }] = await Promise.all([
    yearId ? getStudentAttendance(studentId, yearId) : Promise.resolve(null),
    exam(supabase).from("v_student_subject_trend")
      .select("subject_id, subject_name, subject_code, assessment_name, assessed_on, percent, band, academic_year_id")
      .eq("student_id", studentId)
      .order("assessed_on", { ascending: false })
      .limit(80),
  ]);
  const rows = (trend ?? []) as unknown as TrendRow[];
  // the latest exam: every subject row of the newest assessment (subjects may be written on different days)
  const first = rows[0];
  const latest = first ? rows.filter((r) => r.assessment_name === first.assessment_name && r.academic_year_id === first.academic_year_id) : [];
  const seen = new Set<number>();
  const marks = latest
    .filter((r) => (seen.has(r.subject_id) ? false : (seen.add(r.subject_id), true)))
    .map((r) => ({ key: String(r.subject_id), subject: r.subject_name, code: r.subject_code || r.subject_name.slice(0, 4), pct: Math.round(Number(r.percent)) }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
  const avg = marks.length ? Math.round(marks.reduce((a, m) => a + m.pct, 0) / marks.length) : null;
  const banded = latest.some((r) => r.band);
  // the exam before the latest one, for "up / down since …" (Twin insight)
  const prevRow = rows.find((r) => r.assessment_name !== first?.assessment_name);
  const prevRows = prevRow ? rows.filter((r) => r.assessment_name === prevRow.assessment_name && r.academic_year_id === prevRow.academic_year_id) : [];
  const prevAvg = prevRows.length ? Math.round(prevRows.reduce((a, r) => a + Number(r.percent), 0) / prevRows.length) : null;
  const prevBy = new Map(prevRows.map((r) => [String(r.subject_id), Math.round(Number(r.percent))]));
  for (const m of marks) (m as SubjectMark).prev = prevBy.get(m.key) ?? null;
  return {
    prevExam: prevRow?.assessment_name ?? null,
    prevAvg,
    attPct: att && att.total ? att.pct : null,
    attPresent: att?.present ?? 0,
    attTotal: att?.total ?? 0,
    // oldest first, so the grid reads left to right like a calendar
    days: (att?.recent ?? []).map((r) => ({ date: String(r.on_date), status: r.status as DayStatus })).reverse(),
    exam: first?.assessment_name ?? null,
    marks,
    avg,
    band: avg != null && banded ? bandFor(avg) : null,
  };
}

/** Upcoming events (the latest past ones when nothing is coming up). */
export async function getFamilyEvents(): Promise<EventItem[]> {
  const supabase = await createClient();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const [{ data: future }, { data: recent }] = await Promise.all([
    supabase.from("event").select("id, title, event_type, start_date").gte("start_date", today).order("start_date", { ascending: true }).limit(4),
    supabase.from("event").select("id, title, event_type, start_date").order("start_date", { ascending: false }).limit(4),
  ]);
  const rows = (future && future.length ? future : recent ?? []).slice(0, 4);
  return rows.map((e) => ({ id: e.id, title: e.title, type: e.event_type ?? null, date: String(e.start_date) }));
}

/** The latest notices this person can see. */
// local preview only: sample attachments on the first two notices (nothing stored; never in production)
const SAMPLE_FILES: (NoticeFile[] | undefined)[] = [
  [{ kind: "pdf", name: "Revised timetable.pdf", url: "#", size: "312 KB" }, { kind: "gslide", name: "Trip plan (Google Slides)", url: "#" },
   { kind: "word", name: "Consent form.docx", url: "#", size: "48 KB" }, { kind: "link", name: "Transport routes and timings", url: "https://example.org/routes", site: "example.org" }],
  [{ kind: "excel", name: "Events and houses.xlsx", url: "#", size: "22 KB" }, { kind: "gsheet", name: "House points (Google Sheets)", url: "#" }],
];
export async function getFamilyNotices(): Promise<NoticeItem[]> {
  const rows = await getAnnouncements(4);
  // who sent it: their name and position (owner, 5 Dec: "By name, position")
  const POSITION: Record<string, string> = { principal: "Principal", office: "Office", class_teacher: "Class teacher", subject_teacher: "Teacher", management: "Management", transport: "Transport", support: "Support" };
  // local preview only (owner, 6 Dec): the latest notice without a picture borrows the owner's sample picture, so the
  // design shows a notice with an image. Never in production; nothing is stored.
  const SAMPLE = process.env.NODE_ENV !== "production" ? "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSwtl-P0Z4XgPoAY_7an0KJFSlYDZt_A_P4JNPLExCdXU-mEs7bIgr6Cx0&s=10" : null;
  return rows.map((a, k) => ({ id: a.id, title: a.title, body: a.body, date: a.published_at, imageUrl: a.image_url ?? (k === 0 ? SAMPLE : null),
    by: a.staff ? { name: a.staff.full_name, position: POSITION[a.staff.role] ?? null } : null,
    files: SAMPLE ? SAMPLE_FILES[k] : undefined }));
}

/** The bus card's words. */
export function busLabels(t: TFunction): TransportCardLabels {
  return {
    trackBus: t("transport.trackBus"), notStarted: t("transport.notStarted"), signalLost: t("transport.signalLost"),
    arrivingIn: t("transport.arrivingIn"), atStop: t("transport.atStop"), onTheWay: t("transport.onTheWay"),
    stopsRemaining: t("transport.stopsRemaining"), min: t("transport.min"), minAgo: t("transport.minAgo"),
    liveNow: t("transport.liveNow"), lastSeen: t("transport.lastSeen"), yourStop: t("transport.yourStop"),
    scheduled: t("transport.scheduled"), runFinished: t("transport.runFinished"), nextStop: t("transport.nextStop"),
    passedYourStop: t("transport.passedYourStop"),
  };
}
