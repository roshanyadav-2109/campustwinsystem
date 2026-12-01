import { NextResponse } from "next/server";

// A short OpenAPI description of the read-only CampusTwin API (0512), for an ERP or BI tool to read.
const page = { limit: { name: "limit", in: "query", schema: { type: "integer", maximum: 200 } }, cursor: { name: "cursor", in: "query", schema: { type: "string" } } };
const list = (summary: string, scope: string, extra: object[] = []) => ({
  get: { summary, security: [{ key: [] }], "x-scope": scope, parameters: [page.limit, page.cursor, ...extra], responses: { 200: { description: "{ data: [...], next_cursor }" }, 401: { description: "Bad key" }, 403: { description: "Missing scope or address not allowed" }, 429: { description: "Rate limited" } } },
});
const q = (name: string, type = "string") => ({ name, in: "query", schema: { type } });
const doc = {
  openapi: "3.1.0",
  info: { title: "CampusTwin API", version: "1", description: "Read-only. Send Authorization: Bearer ctk_... Keys are made in Settings, API and webhooks. No dates of birth, contact details, ID numbers, health or discipline records, and no payment modes or bank data are ever returned. Results are released results only." },
  components: { securitySchemes: { key: { type: "http", scheme: "bearer" } } },
  paths: {
    "/api/v1/whoami": { get: { summary: "The key and its institution", security: [{ key: [] }], responses: { 200: { description: "ok" } } } },
    "/api/v1/students": list("Students (admission no, name, class, section, roll no, status)", "students:read", [q("section_id", "integer"), q("status"), q("admission_no"), q("academic_year_id", "integer")]),
    "/api/v1/students/{id}": { get: { summary: "One student", security: [{ key: [] }], "x-scope": "students:read", parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }], responses: { 200: { description: "{ data }" }, 404: { description: "Not found" } } } },
    "/api/v1/classes": list("Classes with sections and student counts", "classes:read"),
    "/api/v1/attendance": list("Attendance counts per student over a range (from, to: at most 92 days; default the last 30)", "attendance:read", [q("from"), q("to"), q("section_id", "integer"), q("student_id", "integer")]),
    "/api/v1/results": list("Released results: kind=marks (schools), semester or courses (colleges)", "results:read", [q("kind"), q("student_id", "integer"), q("section_id", "integer"), q("semester_id", "integer"), q("academic_year_id", "integer")]),
    "/api/v1/fees": list("Fee invoices of a year: amount, paid, balance, due date, status", "fees:read", [q("student_id", "integer"), q("section_id", "integer"), q("status"), q("academic_year_id", "integer")]),
  },
  "x-webhooks": {
    events: ["student.admitted", "attendance.marked (daily summary, 20:00 IST)", "result.published", "fee.paid"],
    signature: "X-Eternity-Signature: v1=hex(HMAC-SHA256(secret, X-Eternity-Timestamp + '.' + raw body)). Reject when the timestamp is more than 5 minutes old.",
  },
};

export function GET() {
  return NextResponse.json(doc, { headers: { "Cache-Control": "public, max-age=3600" } });
}
