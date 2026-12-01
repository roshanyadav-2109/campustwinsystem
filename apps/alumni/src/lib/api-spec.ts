// One description of the Eternity Alumni open API, used by the Developer page and by /api/v1/openapi.json. Read-only.

export const SCOPES: { code: string; label: string; note?: string }[] = [
  { code: "members:read", label: "Read verified alumni who chose to be listed", note: "Name, batch, programme and campus only. Never email, phone, employer or any private field." },
  { code: "events:read", label: "Read public events" },
  { code: "giving:read", label: "Read giving totals", note: "Totals and counts only. Never donor names, PAN or addresses." },
];

export const EVENTS: { code: string; note: string }[] = [
  { code: "member.verified", note: "An alumnus became verified (name, batch, programme, campus; no contact details)." },
  { code: "donation.recorded", note: "A donation was recorded (amount, date, campaign, fund; never the donor's name, PAN or address)." },
  { code: "event.registered", note: "Someone's event registration was confirmed (event, member or guest flag, guests)." },
];

type Param = { name: string; in: "query" | "path"; desc: string; required?: boolean };
export type Endpoint = { method: "GET"; path: string; scope: string; summary: string; params?: Param[]; example: string };

const PAGE: Param[] = [{ name: "limit", in: "query", desc: "1 to 200, default 50." }, { name: "cursor", in: "query", desc: "next_cursor from the previous page." }];

export const ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/whoami", scope: "any", summary: "Check the key: its name, accesses, rate limit and organisation.", example: '{"key":{"id":3,"name":"Website","scopes":["members:read"],"expires_at":null,"rate_limit":300},"organisation":"Demo College"}' },
  { method: "GET", path: "/members", scope: "members:read", summary: "Verified alumni who agreed to be listed, oldest id first.", params: [...PAGE, { name: "batch_year", in: "query", desc: "One batch." }, { name: "programme", in: "query", desc: "One programme, exact text." }],
    example: '{"data":[{"id":41,"full_name":"Asha K","batch_year":2012,"programme":"MBA","campus":"Main","verified_at":"2026-11-02T09:00:00+00:00"}],"next_cursor":null}' },
  { method: "GET", path: "/members/{id}", scope: "members:read", summary: "One listed alumnus.", params: [{ name: "id", in: "path", desc: "Member id.", required: true }],
    example: '{"data":{"id":41,"full_name":"Asha K","batch_year":2012,"programme":"MBA","campus":"Main","verified_at":"2026-11-02T09:00:00+00:00"}}' },
  { method: "GET", path: "/events", scope: "events:read", summary: "Public events.", params: [...PAGE, { name: "from", in: "query", desc: "ISO 8601 time: events starting at or after it." }],
    example: '{"data":[{"id":9,"title":"Annual meet","kind":"meetup","starts_at":"2027-01-10T04:30:00+00:00","venue":"Campus hall","capacity":300}],"next_cursor":null}' },
  { method: "GET", path: "/events/{id}", scope: "events:read", summary: "One public event with its description.", params: [{ name: "id", in: "path", desc: "Event id.", required: true }],
    example: '{"data":{"id":9,"title":"Annual meet","description":"Join us ...","starts_at":"2027-01-10T04:30:00+00:00"}}' },
  { method: "GET", path: "/giving/summary", scope: "giving:read", summary: "Gifts, total and donors for a financial year (April to March), split by fund.", params: [{ name: "fy", in: "query", desc: "The year the financial year starts, for example 2026. Default: this year." }],
    example: '{"data":{"fy":2026,"from":"2026-04-01","to":"2027-03-31","gifts":120,"total":845000,"donors":96,"by_fund_type":{"corpus":500000,"general":345000}}}' },
];

// A small OpenAPI 3 document built from the list above.
export function openApi(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    (paths[e.path] ??= {})[e.method.toLowerCase()] = {
      summary: e.summary, description: e.scope === "any" ? "Needs any valid key." : `Needs the ${e.scope} access.`, security: [{ bearer: [] }],
      parameters: (e.params ?? []).map((x) => ({ name: x.name, in: x.in, required: !!x.required, description: x.desc, schema: { type: "string" } })),
      responses: { "200": { description: "OK", content: { "application/json": { example: JSON.parse(e.example) } } }, "400": { description: "A query value is not valid" }, "401": { description: "Key missing, revoked or expired" },
        "403": { description: "Missing access, address not allowed or plan not live" }, "404": { description: "Not found" }, "405": { description: "The API is read-only" }, "429": { description: "Rate limit; see Retry-After" } },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: "Eternity Alumni API", version: "1.0.0", description: "Read listed alumni, public events and giving totals. Cursor pagination; 300 calls a minute per key by default." },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "An API key starting eak_" } } },
    paths,
  };
}
