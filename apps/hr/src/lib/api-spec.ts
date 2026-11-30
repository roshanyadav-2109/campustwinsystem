// One description of the open API, used by the docs page and by /api/v1/openapi.json.

export const SCOPES: { code: string; label: string; note?: string }[] = [
  { code: "employees:read", label: "Read employees" },
  { code: "employees:write", label: "Create and change employees" },
  { code: "attendance:read", label: "Read attendance" },
  { code: "attendance:write", label: "Send punches" },
  { code: "leave:read", label: "Read leave and leave types" },
  { code: "leave:write", label: "Apply for leave" },
  { code: "payroll:read", label: "Read payroll totals and payslips", note: "Only for people who can see pay; every read is logged." },
  { code: "departments:read", label: "Read departments" },
  { code: "holidays:read", label: "Read holidays" },
];

export const EVENTS: { code: string; note: string }[] = [
  { code: "employee.created", note: "A person was added." },
  { code: "employee.updated", note: "Name, email, phone, department, manager, type, location, grade or status changed (lists the changed fields)." },
  { code: "employee.left", note: "A person's status became left." },
  { code: "leave.requested", note: "A leave request was made." },
  { code: "leave.approved", note: "A leave request was approved." },
  { code: "leave.rejected", note: "A leave request was rejected." },
  { code: "attendance.recorded", note: "Punches arrived (one event per batch: counts and time range)." },
  { code: "payroll.approved", note: "A payroll run was approved. Totals are included only if the person who set up the address can see pay." },
  { code: "payroll.paid", note: "A payroll run was paid. Same rule for totals." },
  { code: "candidate.hired", note: "A candidate was hired as an employee." },
];

type Param = { name: string; in: "query" | "path"; desc: string; required?: boolean };
export type Endpoint = {
  method: "GET" | "POST" | "PATCH";
  path: string;
  scope: string;
  summary: string;
  params?: Param[];
  body?: string;
  example: string;
};

const PAGE: Param[] = [
  { name: "limit", in: "query", desc: "1 to 200, default 50." },
  { name: "cursor", in: "query", desc: "next_cursor from the previous page." },
];

export const ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/whoami", scope: "any", summary: "Check the key: its name, accesses and organisation.", example: '{"key":{"id":3,"name":"Payroll sync","scopes":["employees:read"],"expires_at":null},"organisation":"Acme"}' },
  { method: "GET", path: "/employees", scope: "employees:read", summary: "List employees (name, work email, phone, department, manager, type, status, dates). Never identity numbers, bank details, date of birth or personal email.",
    params: [...PAGE, { name: "updated_since", in: "query", desc: "ISO 8601 time: only people changed since." }, { name: "status", in: "query", desc: "active, on_notice or left." }, { name: "department_id", in: "query", desc: "Only this department." }],
    example: '{"data":[{"id":12,"code":"E012","full_name":"Asha K","email":"asha@acme.in","department":"Finance","status":"active","updated_at":"2026-11-30T05:10:00Z"}],"next_cursor":"12"}' },
  { method: "GET", path: "/employees/{id}", scope: "employees:read", summary: "One employee.", params: [{ name: "id", in: "path", desc: "Employee id.", required: true }], example: '{"data":{"id":12,"code":"E012","full_name":"Asha K"}}' },
  { method: "POST", path: "/employees", scope: "employees:write", summary: "Add an employee.",
    body: '{"code":"E100","full_name":"Ravi P","email":"ravi@acme.in","phone":"98450 00000","department_id":3,"manager_id":12,"employment_type":"permanent","date_of_joining":"2026-12-01"}',
    example: '{"data":{"id":101}}' },
  { method: "PATCH", path: "/employees/{id}", scope: "employees:write", summary: "Change name, email, phone, department, manager, employment type, location or grade. Leaving and pay are not changed through the API.",
    params: [{ name: "id", in: "path", desc: "Employee id.", required: true }], body: '{"phone":"98450 11111","department_id":4}', example: '{"data":{"id":101}}' },
  { method: "GET", path: "/departments", scope: "departments:read", summary: "List departments.", params: PAGE, example: '{"data":[{"id":3,"name":"Finance"}],"next_cursor":null}' },
  { method: "GET", path: "/holidays", scope: "holidays:read", summary: "List holidays of a year.", params: [...PAGE, { name: "year", in: "query", desc: "Default this year." }, { name: "calendar_id", in: "query", desc: "Only this holiday calendar." }],
    example: '{"data":[{"id":5,"day":"2026-12-25","name":"Christmas","calendar_id":1}],"next_cursor":null}' },
  { method: "GET", path: "/leave-types", scope: "leave:read", summary: "List leave types.", params: PAGE, example: '{"data":[{"id":1,"code":"CL","name":"Casual leave","annual_quota":12}],"next_cursor":null}' },
  { method: "GET", path: "/leave-requests", scope: "leave:read", summary: "List leave requests (no reasons).",
    params: [...PAGE, { name: "employee_id", in: "query", desc: "One employee." }, { name: "status", in: "query", desc: "pending, approved, rejected or cancelled." }, { name: "from", in: "query", desc: "Leave ending on or after this date." }, { name: "to", in: "query", desc: "Leave starting on or before this date." }, { name: "updated_since", in: "query", desc: "Made or decided since." }],
    example: '{"data":[{"id":40,"employee_id":12,"leave_type":"Casual leave","from_date":"2026-12-10","to_date":"2026-12-11","days":2,"status":"pending"}],"next_cursor":null}' },
  { method: "POST", path: "/leave-requests", scope: "leave:write", summary: "Apply for leave for an employee. It starts as pending; approval stays in Eternity HR.",
    body: '{"employee_code":"E012","leave_type_code":"CL","from_date":"2026-12-10","to_date":"2026-12-11","half_day":false,"reason":"Family function"}', example: '{"data":{"id":41,"status":"pending"}}' },
  { method: "GET", path: "/attendance", scope: "attendance:read", summary: "Daily attendance, at most 93 days at a time (default the last 31 days).",
    params: [...PAGE, { name: "from", in: "query", desc: "First day, YYYY-MM-DD." }, { name: "to", in: "query", desc: "Last day." }, { name: "employee_id", in: "query", desc: "One employee." }, { name: "updated_since", in: "query", desc: "Worked out again since." }],
    example: '{"data":[{"id":900,"employee_id":12,"day":"2026-11-28","check_in":"2026-11-28T03:45:00Z","check_out":"2026-11-28T12:30:00Z","status":"present","worked_minutes":525}],"next_cursor":null}' },
  { method: "POST", path: "/attendance/punches", scope: "attendance:write", summary: "Send up to 500 punches. Times need a zone (Z or +05:30); without one India time is assumed. Repeats are ignored; attendance is worked out afterwards.",
    body: '{"punches":[{"employee_code":"E012","at":"2026-11-30T09:15:00+05:30"}]}', example: '{"data":{"received":1,"accepted":1,"rejected_indexes":[]}}' },
  { method: "GET", path: "/payroll/runs", scope: "payroll:read", summary: "Payroll runs (not drafts) with totals only.", params: [...PAGE, { name: "status", in: "query", desc: "calculated, submitted, approved, paid or reversed." }],
    example: '{"data":[{"id":7,"month":"2026-11-01","status":"paid","employee_count":120,"total_gross":1450000,"total_net":1210000}],"next_cursor":null}' },
  { method: "GET", path: "/payroll/runs/{id}/payslips", scope: "payroll:read", summary: "Payslip amounts of an approved or paid run. Needs a key made by someone who can see pay, and that person must still be able to.", params: [{ name: "id", in: "path", desc: "Run id.", required: true }, ...PAGE],
    example: '{"data":[{"id":55,"employee_code":"E012","paid_days":30,"gross_pay":52000,"total_deduction":6100,"net_pay":45900}],"next_cursor":null}' },
];

export const BASE_NOTE = "https://<your-address>/api/v1";

export function openApi(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const params = (e.params ?? []).map((p) => ({ name: p.name, in: p.in, required: p.in === "path" || !!p.required, description: p.desc, schema: { type: "string" } }));
    const write = e.method !== "GET";
    (paths[e.path] ??= {})[e.method.toLowerCase()] = {
      summary: e.summary,
      description: e.scope === "any" ? "Works with any valid key." : `Needs the ${e.scope} access.`,
      security: [{ bearer: [] }],
      parameters: write ? [...params, { name: "Idempotency-Key", in: "header", required: false, description: "Repeat-safe writes: the same key and body returns the first answer for 24 hours.", schema: { type: "string", maxLength: 80 } }] : params,
      ...(e.body ? { requestBody: { required: true, content: { "application/json": { schema: { type: "object" }, example: JSON.parse(e.body) } } } } : {}),
      responses: {
        "200": { description: "OK", content: { "application/json": { example: JSON.parse(e.example) } } },
        "400": { description: "Bad parameter" }, "401": { description: "Missing, wrong, revoked or expired key" },
        "403": { description: "Missing access, address not allowed, or pay not allowed" }, "404": { description: "Not found" },
        "422": { description: "A value is not valid" }, "429": { description: "More than 300 calls a minute for this key (see Retry-After)" },
      },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: "Eternity HR API", version: "1", description: "Read and write your own HR data. Keys are made in Settings, Developer. Lists use cursor paging: pass next_cursor as cursor. Errors look like {\"error\":{\"code\":\"...\",\"message\":\"...\"}}. 300 calls a minute per key." },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "Authorization: Bearer ehr_..." } } },
    paths,
  };
}
