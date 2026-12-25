// One description of the open API, used by the Developer page and by /api/v1/openapi.json.

export const EVENTS: { code: string; note: string }[] = [
  {"code": "visitor.checked_in", "note": "A visitor is signed in."},
  {"code": "visitor.checked_out", "note": "A visitor is signed out."},
  {"code": "book.issued", "note": "A library book is lent."},
  {"code": "book.returned", "note": "A library book comes back."},
  {"code": "maintenance.requested", "note": "A maintenance request is raised."},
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
  {"method": "GET", "path": "/hostels/rooms", "scope": "hostels:read", "summary": "Hostel rooms with beds and how many are taken.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "hostel_id", "desc": "one hostel"}]},
  {"method": "GET", "path": "/hostels/allotments", "scope": "hostels:read", "summary": "Who has which bed.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "hostel_id", "desc": "one hostel"}, {"name": "admission_no", "desc": "one student"}, {"name": "all", "desc": "true also lists ended allotments"}]},
  {"method": "GET", "path": "/mess/menus", "scope": "mess:read", "summary": "Mess menus (default: the next 7 days).", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "from", "desc": "YYYY-MM-DD"}, {"name": "to", "desc": "YYYY-MM-DD"}, {"name": "mess_id", "desc": "one mess"}]},
  {"method": "GET", "path": "/mess/attendance", "scope": "mess:read", "summary": "Meals taken (default: the last 7 days).", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "from", "desc": "YYYY-MM-DD"}, {"name": "to", "desc": "YYYY-MM-DD"}, {"name": "mess_id", "desc": "one mess"}]},
  {"method": "GET", "path": "/transport/routes", "scope": "transport:read", "summary": "Routes with their stops.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}]},
  {"method": "GET", "path": "/transport/vehicles", "scope": "transport:read", "summary": "Buses and the routes they run.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}]},
  {"method": "GET", "path": "/transport/riders", "scope": "transport:read", "summary": "Students using transport this year.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "route_id", "desc": "one route"}, {"name": "admission_no", "desc": "one student"}]},
  {"method": "GET", "path": "/library/books", "scope": "library:read", "summary": "The library catalogue.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "q", "desc": "part of the title or author"}, {"name": "isbn", "desc": "exact ISBN"}]},
  {"method": "GET", "path": "/library/issues", "scope": "library:read", "summary": "Loans.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "status", "desc": "open (default), overdue, returned or all"}, {"name": "member_no", "desc": "admission number or employee code"}]},
  {"method": "POST", "path": "/library/issues", "scope": "library:write", "summary": "Lend a book. code is the barcode, RFID tag or accession number. Library limits apply.", "body": {"admission_no": "A-102", "code": "B-00123"}},
  {"method": "POST", "path": "/library/returns", "scope": "library:write", "summary": "Take a book back, by issue_id or by the copy's code.", "body": {"code": "B-00123"}},
  {"method": "GET", "path": "/gate/visitors", "scope": "visitors:read", "summary": "Visitors (default: today). No phone numbers or ID proofs.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "from", "desc": "YYYY-MM-DD"}, {"name": "to", "desc": "YYYY-MM-DD"}, {"name": "inside", "desc": "true for those still on campus"}]},
  {"method": "GET", "path": "/gate/log", "scope": "visitors:read", "summary": "Gate entries and exits (default: today).", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "from", "desc": "YYYY-MM-DD"}, {"name": "to", "desc": "YYYY-MM-DD"}]},
  {"method": "POST", "path": "/gate/visitors", "scope": "visitors:write", "summary": "Sign a visitor in.", "body": {"name": "Ravi Kumar", "phone": "9876500002", "purpose": "Admission enquiry", "meeting": "Office"}},
  {"method": "PATCH", "path": "/gate/visitors/{id}", "scope": "visitors:write", "summary": "Sign a visitor out.", "body": {"out": true}},
  {"method": "GET", "path": "/stores/items", "scope": "stores:read", "summary": "Store items and stock.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "store_id", "desc": "one store"}, {"name": "low", "desc": "true for items at or below the minimum"}]},
  {"method": "GET", "path": "/facilities/requests", "scope": "facilities:read", "summary": "Maintenance requests.", "params": [{"name": "limit", "desc": "1 to 200, default 50"}, {"name": "cursor", "desc": "next_cursor of the previous page"}, {"name": "status", "desc": "new, assigned, in_progress, on_hold, done, closed or cancelled"}]},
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
    info: { title: "Eternity Operations API", version: "1.0.0", description: "Read hostels, mess, transport, library, gate, stores and facilities; sign visitors in and lend books. Cursor pagination; Idempotency-Key on writes; 300 calls a minute per token by default." },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "An API token starting ops_" } } },
    paths,
  };
}
