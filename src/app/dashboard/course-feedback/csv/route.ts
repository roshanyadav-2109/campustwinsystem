import { getSession } from "@/lib/session";
import { getCourseFeedbackReport, CFB_KIND } from "@/lib/data/course-feedback";

// Course feedback results as a CSV for the NAAC file (criteria 1.4 / 2.7): one row per course and teacher, the answers,
// the response rate, the average and each question's average. The database (cfb_report) decides what the person may read;
// scores are blank while open and under the minimum number of answers. No comments (they stay on screen).
const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const session = await getSession();
  if (!session || !session.school.higherEd || session.role === "student") return new Response("Not available", { status: 403 });
  const w = Number(new URL(req.url).searchParams.get("w"));
  if (!Number.isInteger(w) || w <= 0) return new Response("Bad request", { status: 400 });
  const r = await getCourseFeedbackReport(w);
  if (!r) return new Response("Not available", { status: 403 });
  const head = ["Department", "Course code", "Course", "Teacher", "Students asked", "Answered", "Response rate %", "Average (of 5)", ...r.questions.map((q, i) => `Q${i + 1} ${q.prompt}`)];
  const lines = r.rows.map((x) => [x.department ?? "", x.code, x.course, x.teacher, x.due, x.done, x.due ? Math.round((x.done / x.due) * 100) : 0,
    x.shown ? x.average : "", ...r.questions.map((q) => (x.shown ? x.byQuestion?.[q.k] ?? "" : ""))]);
  const csv = [head, ...lines].map((l) => l.map(cell).join(",")).join("\r\n");
  const name = `course-feedback-${CFB_KIND[r.kind].toLowerCase()}-${r.id}.csv`;
  return new Response("﻿" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
}
