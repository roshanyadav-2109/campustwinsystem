// One description of the open API, used by the docs page and by /api/v1/openapi.json.

export const SCOPES: { code: string; label: string; note?: string }[] = [
  { code: "accounts:read", label: "Read the chart of accounts" },
  { code: "parties:read", label: "Read customers and vendors" },
  { code: "parties:write", label: "Create and change customers and vendors" },
  { code: "vouchers:read", label: "Read vouchers (posted, draft, cancelled) with their ledger entries", note: "The Tally helper needs only this." },
  { code: "vouchers:write", label: "Create draft journals and payments", note: "Drafts only. Posting stays in the app, with approvals." },
  { code: "invoices:read", label: "Read sales invoices, purchase bills and credit and debit notes, with what is still unpaid" },
  { code: "invoices:write", label: "Create draft sales invoices and purchase bills", note: "Drafts only." },
  { code: "fees:read", label: "Read fee demands, fee receipts and fee payers", note: "No phone numbers or emails." },
  { code: "receipts:write", label: "Create draft receipts", note: "Drafts only." },
  { code: "reports:read", label: "Read trial balance, profit and loss, balance sheet" },
  { code: "bank:read", label: "Read bank accounts (last 4 digits only) and statement lines" },
];

export const EVENTS: { code: string; note: string }[] = [
  { code: "voucher.posted", note: "A voucher was posted (any kind)." },
  { code: "voucher.cancelled", note: "A posted voucher was cancelled." },
  { code: "invoice.posted", note: "A sales invoice, purchase bill, credit note or debit note was posted." },
  { code: "receipt.posted", note: "A receipt voucher was posted." },
  { code: "fee.demand_created", note: "Fee demands were raised (one event per batch: counts, amount and id range)." },
  { code: "fee.receipt_posted", note: "A fee receipt was collected." },
  { code: "approval.requested", note: "Something needs a second person's approval." },
  { code: "approval.decided", note: "An approval was approved or rejected." },
  { code: "bank.import_completed", note: "A bank statement file was read (counts added, duplicates and invalid rows)." },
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
const RANGE: Param[] = [
  { name: "from", in: "query", desc: "Earliest date, YYYY-MM-DD." },
  { name: "to", in: "query", desc: "Latest date, YYYY-MM-DD." },
];

export const ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/whoami", scope: "any", summary: "Check the key: its name, accesses, rate limit and organisation.", example: '{"key":{"id":3,"name":"ERP sync","scopes":["vouchers:read"],"expires_at":null,"rate_limit":300},"organisation":"Demo School"}' },
  { method: "GET", path: "/accounts", scope: "accounts:read", summary: "The chart of accounts.", params: [...PAGE, { name: "active", in: "query", desc: "true or false." }],
    example: '{"data":[{"id":12,"code":"1121","name":"Bank - HDFC","root_type":"asset","account_type":"bank","parent_id":4,"is_group":false,"active":true,"tally_group":"Bank Accounts"}],"next_cursor":"12"}' },
  { method: "GET", path: "/parties", scope: "parties:read", summary: "Customers and vendors.", params: [...PAGE, { name: "kind", in: "query", desc: "customer, vendor or both." }, { name: "q", in: "query", desc: "Part of the name." }],
    example: '{"data":[{"id":5,"kind":"customer","name":"Asha K","gstin":null,"state_code":"29","email":"asha@x.in","phone":null,"address":null,"active":true}],"next_cursor":null}' },
  { method: "GET", path: "/parties/{id}", scope: "parties:read", summary: "One customer or vendor.", params: [{ name: "id", in: "path", desc: "Party id.", required: true }], example: '{"data":{"id":5,"kind":"customer","name":"Asha K"}}' },
  { method: "POST", path: "/parties", scope: "parties:write", summary: "Add a customer or vendor.", body: '{"name":"Ravi Traders","kind":"vendor","gstin":"29AABCD1234E1Z5","state_code":"29","email":"ravi@x.in"}', example: '{"data":{"id":41}}' },
  { method: "PATCH", path: "/parties/{id}", scope: "parties:write", summary: "Change a customer or vendor (any of name, kind, gstin, state_code, email, phone, address, active).", params: [{ name: "id", in: "path", desc: "Party id.", required: true }], body: '{"phone":"98450 00000"}', example: '{"data":{"id":41}}' },
  { method: "GET", path: "/vouchers", scope: "vouchers:read", summary: "Vouchers in posting order. Walk it with the cursor to follow new postings; it is what the Tally helper does. Entries from very recent postings appear after about 2 seconds.",
    params: [...PAGE, { name: "status", in: "query", desc: "posted (default), draft, cancelled or any." }, { name: "kind", in: "query", desc: "journal, sales_invoice, purchase_bill, receipt, payment, contra, credit_note, debit_note." }, { name: "party_id", in: "query", desc: "One party." }, ...RANGE,
      { name: "lines", in: "query", desc: "1 adds the ledger entries of each posted voucher (page size is then at most 100)." }, { name: "posted_since", in: "query", desc: "ISO 8601 time, used when there is no cursor yet." }],
    example: '{"data":[{"id":88,"kind":"sales_invoice","number":"SI-0007","date":"2026-12-01","status":"posted","party_name":"Asha K","total":1001,"posted_at":"2026-12-01T03:21:52.520189+00:00","lines":[{"account_code":"1200","account_name":"Student receivable","party_name":"Asha K","debit":1001,"credit":0}]}],"next_cursor":"1796095312520189_88"}' },
  { method: "GET", path: "/vouchers/{id}", scope: "vouchers:read", summary: "One voucher of any status, with items, journal lines, allocations and posted ledger entries.", params: [{ name: "id", in: "path", desc: "Voucher id.", required: true }], example: '{"data":{"id":88,"kind":"sales_invoice","status":"posted","items":[],"lines":[]}}' },
  { method: "POST", path: "/vouchers", scope: "vouchers:write", summary: "Create a DRAFT journal or payment. The draft appears in the app for someone to review and post. Journals must balance.",
    body: '{"kind":"journal","date":"2026-12-01","reference":"ERP-9","narration":"Reclass","external_ref":"erp-9","lines":[{"account_id":12,"debit":100},{"account_id":30,"credit":100}]}',
    example: '{"data":{"id":91,"kind":"journal","status":"draft"}}' },
  { method: "GET", path: "/invoices", scope: "invoices:read", summary: "Sales invoices, purchase bills, credit and debit notes, with outstanding (unpaid) amount for posted ones.", params: [...PAGE, { name: "status", in: "query", desc: "posted (default), draft, cancelled or any." }, { name: "kind", in: "query", desc: "sales_invoice, purchase_bill, credit_note, debit_note." }, { name: "party_id", in: "query", desc: "One party." }, ...RANGE],
    example: '{"data":[{"id":88,"kind":"sales_invoice","number":"SI-0007","total":1001,"outstanding":701}],"next_cursor":null}' },
  { method: "POST", path: "/invoices", scope: "invoices:write", summary: "Create a DRAFT sales invoice (type sales) or purchase bill (type purchase). tax_rate is one of 0, 0.25, 3, 5, 12, 18, 28.",
    body: '{"type":"sales","date":"2026-12-01","due_date":"2026-12-15","party_id":5,"reference":"ERP-1","external_ref":"erp-inv-1","items":[{"description":"Tuition","account_id":40,"qty":1,"rate":1000,"tax_rate":0}]}',
    example: '{"data":{"id":92,"kind":"sales_invoice","status":"draft"}}' },
  { method: "POST", path: "/receipts", scope: "receipts:write", summary: "Create a DRAFT receipt from a customer, optionally matched to posted invoices of that customer (allocations).",
    body: '{"date":"2026-12-01","party_id":5,"amount":300,"cash_account_id":12,"reference":"UTR123","allocations":[{"invoice_id":88,"amount":300}]}', example: '{"data":{"id":93,"kind":"receipt","status":"draft"}}' },
  { method: "GET", path: "/fees/demands", scope: "fees:read", summary: "Fee demands per payer.", params: [...PAGE, { name: "payer_id", in: "query", desc: "One payer." }, { name: "status", in: "query", desc: "open, paid or cancelled." }, { name: "from", in: "query", desc: "Due on or after." }, { name: "to", in: "query", desc: "Due on or before." }],
    example: '{"data":[{"id":301,"payer_id":9,"payer_name":"Asha K","admission_no":"A-102","label":"Term 1","due_date":"2026-06-10","net":12000,"paid":5000,"status":"open"}],"next_cursor":"301"}' },
  { method: "GET", path: "/fees/receipts", scope: "fees:read", summary: "Fee receipts.", params: [...PAGE, { name: "payer_id", in: "query", desc: "One payer." }, { name: "status", in: "query", desc: "posted, cancelled or bounced." }, ...RANGE],
    example: '{"data":[{"id":55,"number":"FR-0055","payer_id":9,"receipt_date":"2026-06-02","amount":5000,"mode":"upi","status":"posted"}],"next_cursor":null}' },
  { method: "GET", path: "/fees/payers", scope: "fees:read", summary: "Fee payers (students). No phone numbers or emails.", params: [...PAGE, { name: "status", in: "query", desc: "active or left." }],
    example: '{"data":[{"id":9,"name":"Asha K","admission_no":"A-102","class_key":"7","section":"A","category":"general","status":"active"}],"next_cursor":null}' },
  { method: "GET", path: "/reports/trial-balance", scope: "reports:read", summary: "Trial balance of a period (default: this financial year up to today).", params: [...RANGE, { name: "as_on", in: "query", desc: "Used when from and to are not given." }],
    example: '{"from":"2026-04-01","to":"2026-12-01","data":[{"account_id":12,"code":"1121","name":"Bank - HDFC","root_type":"asset","opening":0,"debit":5000,"credit":0,"closing":5000}]}' },
  { method: "GET", path: "/reports/profit-and-loss", scope: "reports:read", summary: "Income and expenses of a period.", params: RANGE,
    example: '{"from":"2026-04-01","to":"2026-12-01","data":[{"code":"4200","name":"Tuition fees","root_type":"income","amount":1001}],"total_income":1001,"total_expense":0,"net_surplus":1001}' },
  { method: "GET", path: "/reports/balance-sheet", scope: "reports:read", summary: "Assets, liabilities and equity on a date.", params: [{ name: "as_on", in: "query", desc: "YYYY-MM-DD, default today." }],
    example: '{"as_on":"2026-12-01","data":[{"section":"Assets","code":"1121","name":"Bank - HDFC","amount":5000}],"unclosed_profit":1001,"total_assets":5000,"total_liabilities_and_equity":5000}' },
  { method: "GET", path: "/bank/accounts", scope: "bank:read", summary: "Bank accounts (account number shown as last 4 digits).", params: PAGE, example: '{"data":[{"id":2,"label":"Main","bank_name":"HDFC","account_no_last4":"••••4321","active":true}],"next_cursor":null}' },
  { method: "GET", path: "/bank/statement-lines", scope: "bank:read", summary: "Imported bank statement lines.", params: [...PAGE, { name: "bank_account_id", in: "query", desc: "One bank account." }, { name: "status", in: "query", desc: "open, matched or ignored." }, ...RANGE],
    example: '{"data":[{"id":700,"bank_account_id":2,"txn_date":"2026-12-01","description":"UPI/Asha K","debit":0,"credit":5000,"status":"open"}],"next_cursor":"700"}' },
];

// A small OpenAPI 3 document built from the list above (no schemas for the bodies: the guide shows examples).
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
        ...(e.method === "GET" ? {} : { "201": { description: "Created (a draft or a party)" } }),
        "400": { description: "A query value is not valid" }, "401": { description: "Key missing, revoked or expired" }, "403": { description: "Missing access, address not allowed or plan not live" },
        "404": { description: "Not found" }, "409": { description: "external_ref already used" }, "422": { description: "A value was refused" }, "429": { description: "Rate limit; see Retry-After" },
      },
    };
  }
  return {
    openapi: "3.0.3",
    info: { title: "Eternity Finance API", version: "1.0.0", description: "Read your books, and create drafts and parties. Posting stays in the app. Cursor pagination; Idempotency-Key on writes; 300 calls a minute per key by default." },
    servers: [{ url: `${origin}/api/v1` }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "An API key starting efn_" } } },
    paths,
  };
}
