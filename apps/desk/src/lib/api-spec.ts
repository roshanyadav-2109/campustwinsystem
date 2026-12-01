// One description of the Eternity Desk open API, used by the guide page and by /api/v1/openapi.json.

export const SCOPES: { code: string; label: string; note?: string }[] = [
  { code: "tickets:read", label: "Read tickets, their public conversation and the request types", note: "Never internal notes. A confidential case shows only its id, reference, type and a confidential flag." },
  { code: "requesters:read", label: "See who a ticket is from (name and email)", note: "Never for anonymous tickets, never for confidential cases." },
  { code: "tickets:write", label: "Create tickets", note: "Create only: a key cannot change a status, assign, reply as an agent, close or delete. Confidential types cannot be created through a key." },
  { code: "articles:read", label: "Read published knowledge base articles (public and requester articles)", note: "Articles for agents only are never available." },
];

export const EVENTS: { code: string; note: string }[] = [
  { code: "ticket.created", note: "A ticket was created (portal, email, agent or API)." },
  { code: "ticket.status_changed", note: "A ticket moved to another status, with the old and new status." },
  { code: "ticket.breached", note: "A ticket missed its first-response or resolution time (respond or resolve)." },
  { code: "csat.received", note: "A requester rated a resolved ticket." },
];

type Param = { name: string; in: "query" | "path"; desc: string; required?: boolean };
export type Endpoint = {
  method: "GET" | "POST";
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
  { method: "GET", path: "/whoami", scope: "any", summary: "Check the key: its name, accesses, rate limit and organisation.", example: '{"key":{"id":3,"name":"Website","scopes":["tickets:read"],"expires_at":null,"rate_limit":300},"organisation":"Demo College"}' },
  { method: "GET", path: "/ticket-types", scope: "tickets:read", summary: "The request types people can raise (public, not confidential). Use the id as type_id when creating a ticket.", params: PAGE,
    example: '{"data":[{"id":4,"name":"Fee query","kind":"request"}],"next_cursor":null}' },
  { method: "GET", path: "/tickets", scope: "tickets:read", summary: "Tickets, oldest id first. Walk it with the cursor; use updated_since to follow changes (a status or updated_since filter leaves confidential cases out).",
    params: [...PAGE, { name: "status", in: "query", desc: "open, in_progress, waiting, resolved or closed." }, { name: "type_id", in: "query", desc: "One request type." },
      { name: "updated_since", in: "query", desc: "ISO 8601 time." }, { name: "source_product", in: "query", desc: "Tickets that came from one product or system." }, { name: "source_ref", in: "query", desc: "Your own reference (with source_product)." }],
    example: '{"data":[{"id":120,"ref":"MIT-26-0048213","subject":"Fee receipt missing","kind":"request","type_id":4,"status":"open","priority":"normal","source":"web","created_at":"2026-12-01T05:10:00+00:00","updated_at":"2026-12-01T05:10:00+00:00","confidential":false}],"next_cursor":"120"}' },
  { method: "GET", path: "/tickets/{id}", scope: "tickets:read", summary: "One ticket with its public conversation (no internal notes). Add requesters:read access to see the requester.", params: [{ name: "id", in: "path", desc: "Ticket id.", required: true }],
    example: '{"data":{"id":120,"ref":"MIT-26-0048213","subject":"Fee receipt missing","description":"I paid on 1 Dec ...","status":"open","messages":[{"author_kind":"agent","body":"We are checking.","created_at":"2026-12-01T06:00:00+00:00"}]}}' },
  { method: "POST", path: "/tickets", scope: "tickets:write", summary: "Create a ticket. Send external_ref (your own number) to make it safe to repeat: the same one answers 409 with the first ticket's id. Rules for assignment and response times run as usual.",
    body: '{"subject":"Fee receipt missing","description":"I paid on 1 Dec and have no receipt.","type_id":4,"priority":"normal","requester_name":"Asha K","requester_email":"asha@example.in","external_ref":"crm-9912","source_product":"crm"}',
    example: '{"data":{"id":121,"ref":"MIT-26-0048214","public_token":"3f2c5d3e-0000-4000-8000-000000000000","created":true}}' },
  { method: "GET", path: "/articles", scope: "articles:read", summary: "Published knowledge base articles for the public and for requesters.", params: [...PAGE, { name: "q", in: "query", desc: "Search words." }, { name: "audience", in: "query", desc: "public or requesters." }],
    example: '{"data":[{"id":7,"slug":"how-to-download-a-fee-receipt","title":"How do I download a fee receipt?","audience":"public","updated_at":"2026-11-20T09:00:00+00:00"}],"next_cursor":null}' },
  { method: "GET", path: "/articles/{id}", scope: "articles:read", summary: "One article with its full text. The id may also be the slug.", params: [{ name: "id", in: "path", desc: "Article id or slug.", required: true }],
    example: '{"data":{"id":7,"slug":"how-to-download-a-fee-receipt","title":"How do I download a fee receipt?","body":"Open ...","audience":"public"}}' },
];

// A small OpenAPI 3 document built from the list above.
export function openApi(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const p = (paths[e.path] ??= {});
    p[e.method.toLowerCase()] = {
      summary: e.summary,
      description: e.scope === "any" ? "Needs any valid key." : `Needs the ${e.scope} access.`,
      security: [{ bearer: [] }],
      parameters: (e.params ?? []).map((x) => ({ name: x.name, in: x.in, required: !!x.required, description: x.desc, schema: { type: "string" } })),
      ...(e.body ? { requestBody: { required: true, content: { "application/json": { example: JSON.parse(e.body) } } } } : {}),
      responses: {
        "200": { description: "OK", content: { "application/json": { example: JSON.parse(e.example) } } },
        ...(e.method === "GET" ? {} : { "201": { description: "Created" } }),
        "400": { description: "A query value is not valid" }, "401": { description: "Key missing, revoked or expired" }, "403": { description: "Missing access, address not allowed or plan not live" },
        "404": { description: "Not found" }, "409": { description: "external_ref already used" }, "422": { description: "A value was refused" }, "429": { description: "Rate limit; see Retry-After" },
      },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: "Eternity Desk API", version: "1.0.0", description: "Read tickets and knowledge base articles, and create tickets. Cursor pagination; Idempotency-Key on writes; 300 calls a minute per key by default." },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "An API key starting edk_" } } },
    paths,
  };
}
