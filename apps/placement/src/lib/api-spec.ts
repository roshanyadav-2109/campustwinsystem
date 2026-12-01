// One description of the Eternity Placement open API, used by the Developer page and by /api/v1/openapi.json. Read-only.
// Never returns email, phone, date of birth, gender, marks or ID numbers.

export const SCOPES: { code: string; label: string; note?: string }[] = [
  { code: "students:read", label: "Read students", note: "Roll number, name, programme, branch, department, campus, batch and placement status. No contact details or marks." },
  { code: "companies:read", label: "Read companies", note: "Name, sector, website, size, tier and status. No contacts." },
  { code: "drives:read", label: "Read drives and their open jobs" },
  { code: "applications:read", label: "Read applications", note: "Who applied to which job and the stage reached." },
  { code: "offers:read", label: "Read offers", note: "Company, role, CTC, dates and status. No letters." },
  { code: "reports:read", label: "Read placement summary", note: "Students and placed counts by batch and programme." },
];

export const EVENTS: { code: string; note: string }[] = [
  { code: "offer.accepted", note: "A student accepted an offer (offer id, student id, company, role, CTC, joining date)." },
  { code: "application.status_changed", note: "An application moved stage (from, to; application, job and student ids)." },
  { code: "drive.created", note: "A drive was created (company, title, kind, start date)." },
  { code: "student.placed", note: "A student's status became placed (id, roll number, programme, batch; no contact details)." },
];

type Param = { name: string; in: "query" | "path"; desc: string; required?: boolean };
export type Endpoint = { method: "GET"; path: string; scope: string; summary: string; params?: Param[]; example: string };

const PAGE: Param[] = [{ name: "limit", in: "query", desc: "1 to 200, default 50." }, { name: "cursor", in: "query", desc: "next_cursor from the previous page." }];
const ID = (what: string): Param[] => [{ name: "id", in: "path", desc: `${what} id.`, required: true }];

export const ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/whoami", scope: "any", summary: "Check the key: its name, accesses, rate limit and organisation.",
    example: '{"key":{"id":3,"name":"ERP","scopes":["students:read"],"expires_at":null,"rate_limit":300},"organisation":"Demo College"}' },
  { method: "GET", path: "/students", scope: "students:read", summary: "Students, oldest id first.",
    params: [...PAGE, { name: "batch_year", in: "query", desc: "One batch, e.g. 2026." }, { name: "programme", in: "query", desc: "Exact programme name." }, { name: "status", in: "query", desc: "active, placed, opted_out, debarred or graduated." }],
    example: '{"data":[{"id":41,"roll_number":"21CS041","full_name":"Asha K","programme":"BTech","branch":"CSE","batch_year":2026,"status":"placed"}],"next_cursor":null}' },
  { method: "GET", path: "/students/{id}", scope: "students:read", summary: "One student.", params: ID("Student"), example: '{"data":{"id":41,"full_name":"Asha K","status":"placed"}}' },
  { method: "GET", path: "/companies", scope: "companies:read", summary: "Companies.", params: [...PAGE, { name: "status", in: "query", desc: "prospect, invited, active or blacklisted." }],
    example: '{"data":[{"id":7,"name":"Acme","sector":"IT","tier":"dream","status":"active"}],"next_cursor":null}' },
  { method: "GET", path: "/companies/{id}", scope: "companies:read", summary: "One company.", params: ID("Company"), example: '{"data":{"id":7,"name":"Acme"}}' },
  { method: "GET", path: "/drives", scope: "drives:read", summary: "Drives with their open and closed jobs.", params: [...PAGE, { name: "status", in: "query", desc: "planned, registration_open, in_progress, completed or cancelled." }],
    example: '{"data":[{"id":12,"company_id":7,"title":"Acme 2026","kind":"on_campus","status":"in_progress","jobs":[{"id":30,"title":"Engineer","ctc_min":800000}]}],"next_cursor":null}' },
  { method: "GET", path: "/drives/{id}", scope: "drives:read", summary: "One drive.", params: ID("Drive"), example: '{"data":{"id":12,"title":"Acme 2026"}}' },
  { method: "GET", path: "/applications", scope: "applications:read", summary: "Applications.",
    params: [...PAGE, { name: "job_id", in: "query", desc: "One job." }, { name: "drive_id", in: "query", desc: "One drive." }, { name: "status", in: "query", desc: "registered, shortlisted, rejected, offered, joined, withdrawn or no_show." }],
    example: '{"data":[{"id":90,"job_id":30,"drive_id":12,"company_id":7,"student_id":41,"status":"shortlisted"}],"next_cursor":null}' },
  { method: "GET", path: "/applications/{id}", scope: "applications:read", summary: "One application.", params: ID("Application"), example: '{"data":{"id":90,"status":"shortlisted"}}' },
  { method: "GET", path: "/offers", scope: "offers:read", summary: "Offers.", params: [...PAGE, { name: "status", in: "query", desc: "issued, accepted, declined, expired, revoked, joined or reneged." }],
    example: '{"data":[{"id":5,"student_id":41,"company_id":7,"kind":"offer","title":"Engineer","ctc_total":900000,"status":"accepted"}],"next_cursor":null}' },
  { method: "GET", path: "/offers/{id}", scope: "offers:read", summary: "One offer.", params: ID("Offer"), example: '{"data":{"id":5,"status":"accepted"}}' },
  { method: "GET", path: "/reports/summary", scope: "reports:read", summary: "Students and placed counts by batch and programme (opted-out students left out).",
    params: [{ name: "batch_year", in: "query", desc: "One batch." }],
    example: '{"data":{"by_programme":[{"batch_year":2026,"programme":"BTech","students":240,"placed":198}],"note":"Supporting data..."}}' },
];

// A small OpenAPI 3 document built from the list above.
export function openApi(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    (paths[e.path] ??= {})[e.method.toLowerCase()] = {
      summary: e.summary, description: e.scope === "any" ? "Needs any valid key." : `Needs the ${e.scope} access.`, security: [{ bearer: [] }],
      parameters: (e.params ?? []).map((x) => ({ name: x.name, in: x.in, required: !!x.required, description: x.desc, schema: { type: "string" } })),
      responses: { "200": { description: "OK", content: { "application/json": { example: JSON.parse(e.example) } } }, "400": { description: "A query value is not valid" },
        "401": { description: "Key missing, revoked or expired" }, "403": { description: "Missing access, address not allowed or plan not live" }, "404": { description: "Not found" },
        "405": { description: "The API is read-only" }, "429": { description: "Rate limit; see Retry-After" } },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: "Eternity Placement API", version: "1.0.0", description: "Read students, companies, drives, applications, offers and a placement summary. Cursor pagination; 300 calls a minute per key by default." },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "An API key starting epk_" } } },
    paths,
  };
}
