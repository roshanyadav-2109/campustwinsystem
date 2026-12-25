// One description of the open API, used by the Developer page and by /api/v1/openapi.json.

export const EVENTS: { code: string; note: string }[] = [
  {"code": "lead.created", "note": "An enquiry is added (form, office, API or feed; not file imports)."},
  {"code": "lead.stage_changed", "note": "An enquiry moves to another stage."},
  {"code": "application.submitted", "note": "An application is submitted."},
];

export type Endpoint = {
  method: "GET" | "POST" | "PATCH";
  path: string;
  scope: string;
  summary: string;
  params?: { name: string; desc: string }[];
  body?: Record<string, unknown>;
};

export const ENDPOINTS: Endpoint[] = [
  {"method": "GET", "path": "/whoami", "scope": "any", "summary": "Check the token: its name, accesses and rate limit."},
  {"method": "GET", "path": "/leads", "scope": "leads:read", "summary": "Enquiries.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "stage", "desc": "new, contacted, interested, visit_booked, visited, applied, offered, admitted or lost"}, {"name": "temperature", "desc": "hot, warm or cold"}, {"name": "source_id", "desc": "one source"}, {"name": "programme_code", "desc": "one programme"}, {"name": "owner_id", "desc": "one counsellor"}, {"name": "phone", "desc": "exact phone"}, {"name": "email", "desc": "exact email"}, {"name": "q", "desc": "part of the name"}, {"name": "updated_since", "desc": "ISO 8601 time"}, {"name": "follow_up_before", "desc": "ISO 8601 time"}]},
  {"method": "GET", "path": "/leads/{id}", "scope": "leads:read", "summary": "One enquiry with its last 50 timeline entries."},
  {"method": "POST", "path": "/leads", "scope": "leads:write", "summary": "Add an enquiry (website and ad forms). consent must be true. A repeat of an open enquiry (same phone or email) is added to its timeline and answers 200 with repeat true.", "body": {"full_name": "Asha Rao", "phone": "9876500001", "email": "asha@example.com", "programme_code": "BCA", "city": "Jaipur", "source": "Website enquiry form", "utm": {"utm_source": "google", "utm_campaign": "bca27"}, "note": "Asked about hostel", "consent": true}},
  {"method": "PATCH", "path": "/leads/{id}", "scope": "leads:write", "summary": "Change an enquiry. stage may be new, contacted, interested, visit_booked, visited or lost (lost needs lost_reason).", "body": {"stage": "interested", "temperature": "hot", "next_follow_up_at": "2027-01-10T11:00:00+05:30"}},
  {"method": "POST", "path": "/leads/{id}/activities", "scope": "leads:write", "summary": "Log a call, WhatsApp, SMS, email, visit or note.", "body": {"kind": "call", "outcome": "connected", "note": "Will visit on Saturday", "next_follow_up_at": "2027-01-10T11:00:00+05:30"}},
  {"method": "GET", "path": "/applications", "scope": "applications:read", "summary": "Applications (no date of birth, address, category, documents or answers).", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "status", "desc": "draft, submitted, returned, under_review, verified, rejected or withdrawn"}, {"name": "lead_id", "desc": "one enquiry"}, {"name": "updated_since", "desc": "ISO 8601 time"}]},
  {"method": "GET", "path": "/applications/{id}", "scope": "applications:read", "summary": "One application."},
  {"method": "GET", "path": "/tasks", "scope": "tasks:read", "summary": "Follow-up tasks.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "done", "desc": "true for finished tasks, default open"}, {"name": "lead_id", "desc": "one enquiry"}, {"name": "owner_id", "desc": "one counsellor"}, {"name": "due_before", "desc": "ISO 8601 time"}]},
  {"method": "POST", "path": "/tasks", "scope": "tasks:write", "summary": "Add a follow-up task.", "body": {"lead_id": 12, "title": "Call back about fees", "due_at": "2027-01-10T11:00:00+05:30"}},
  {"method": "PATCH", "path": "/tasks/{id}", "scope": "tasks:write", "summary": "Finish or change a task.", "body": {"done": true}},
  {"method": "GET", "path": "/sources", "scope": "sources:read", "summary": "Lead sources and campaigns with their cost.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}]},
  {"method": "GET", "path": "/programmes", "scope": "sources:read", "summary": "Programmes (use the code in a lead).", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}]},
  {"method": "GET", "path": "/counsellors", "scope": "counsellors:read", "summary": "Counsellors and how many open enquiries each holds."},
];

// A small OpenAPI 3 document built from the list above (no schemas: the bodies are shown as examples).
export function openApi(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const p = (paths[e.path] ??= {});
    p[e.method.toLowerCase()] = {
      summary: e.summary,
      description: e.scope === "any" ? "Needs any valid token." : `Needs the ${e.scope} access.`,
      security: [{ bearer: [] }],
      parameters: [
        ...(e.path.includes("{id}") ? [{ name: "id", in: "path", required: true, schema: { type: "string" } }] : []),
        ...(e.params ?? []).map((x) => ({ name: x.name, in: "query", required: false, description: x.desc, schema: { type: "string" } })),
      ],
      ...(e.body ? { requestBody: { required: true, content: { "application/json": { example: e.body } } } } : {}),
      responses: {
        "200": { description: "OK" },
        ...(e.method === "POST" ? { "201": { description: "Created" } } : {}),
        "400": { description: "A query value is not valid" }, "401": { description: "Token missing, revoked or expired" },
        "403": { description: "Missing access, address not allowed or not available to this institution" },
        "404": { description: "Not found" }, "422": { description: "A value was refused" }, "429": { description: "Rate limit; see Retry-After" },
      },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: "Eternity Admissions API", version: "1.0.0", description: "Add and follow up enquiries, and read applications. Cursor pagination; Idempotency-Key on writes; 300 calls a minute per token by default." },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "An API token starting adm_" } } },
    paths,
  };
}
