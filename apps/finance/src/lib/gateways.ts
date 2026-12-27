// 0864: the payment gateways the office can connect in Finance (the same seven CampusTwin's connectors take payments through).
// Public fields are kept in the gateway's settings; secret ones only in the vault (never shown again). Field names are the
// database's (fin._gw_fields) and CampusTwin's (src/core/payments/choices.ts GATEWAY_FIELDS).
export type GatewayField = { name: string; label: string; secret: boolean; optional?: boolean; hint?: string };

export const PROVIDERS: { id: string; label: string }[] = [
  { id: "razorpay", label: "Razorpay" },
  { id: "payu", label: "PayU" },
  { id: "cashfree", label: "Cashfree" },
  { id: "ccavenue", label: "CCAvenue" },
  { id: "easebuzz", label: "Easebuzz" },
  { id: "hdfc", label: "HDFC SmartGateway" },
  { id: "paytm", label: "Paytm" },
  { id: "sabpaisa", label: "SabPaisa" },
  { id: "instamojo", label: "Instamojo" },
  { id: "test", label: "Test gateway (no real money)" },
];
export const PROVIDER_LABEL: Record<string, string> = Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label]));

export const FIELDS: Record<string, GatewayField[]> = {
  razorpay: [
    { name: "key_id", label: "Key ID", secret: false, hint: "Razorpay dashboard, Account and settings, API keys" },
    { name: "key_secret", label: "Key secret", secret: true },
    // the webhook secret is made by Finance itself (0865, as CampusTwin does) and shown once: see the gateways page
  ],
  payu: [
    { name: "key", label: "Merchant key", secret: false, hint: "PayU dashboard, Developers, API keys" },
    { name: "salt", label: "Salt (v1)", secret: true },
  ],
  cashfree: [
    { name: "app_id", label: "App ID (client id)", secret: false, hint: "Cashfree dashboard, Developers, API keys" },
    { name: "secret_key", label: "Secret key (client secret)", secret: true },
  ],
  ccavenue: [
    { name: "merchant_id", label: "Merchant ID", secret: false, hint: "CCAvenue dashboard, Settings, API keys" },
    { name: "access_code", label: "Access code", secret: false },
    { name: "working_key", label: "Working key", secret: true },
  ],
  hdfc: [
    { name: "merchant_id", label: "Merchant ID", secret: false, hint: "Given by HDFC Bank with the SmartGateway account" },
    { name: "reseller_id", label: "Reseller ID", secret: false },
    { name: "api_key", label: "API key", secret: true },
  ],
  easebuzz: [
    { name: "key", label: "Merchant key", secret: false, hint: "Easebuzz dashboard, Settings, API keys" },
    { name: "salt", label: "Salt", secret: true },
  ],
  paytm: [
    { name: "merchant_id", label: "Merchant ID (MID)", secret: false, hint: "Paytm dashboard, Developer settings, API keys" },
    { name: "merchant_key", label: "Merchant key", secret: true },
  ],
  sabpaisa: [
    { name: "merchant_id", label: "Client code (merchant ID)", secret: false, hint: "Given by SabPaisa; also in its dashboard" },
    { name: "api_key", label: "API key", secret: true },
    { name: "secret_key", label: "Secret key", secret: true },
  ],
  instamojo: [
    { name: "client_id", label: "Client ID", secret: false, hint: "instamojo.com/integrations, API credentials" },
    { name: "client_secret", label: "Client secret", secret: true },
  ],
  test: [],
};

export const ORDER_STATUS: Record<string, string> = {
  created: "Started", pending: "Bank processing", paid: "Paid", failed: "Failed", expired: "Abandoned", review: "Needs checking",
};
export const ENTITY_TYPES: [string, string][] = [
  ["trust", "Trust"], ["society", "Society"], ["company", "Company"], ["section8", "Section 8 company"], ["government", "Government"],
  ["proprietor", "Proprietor"], ["partnership", "Partnership"], ["other", "Other"],
];

// Past payments (1073): which gateways can list payments of a date range through their API, and what to know about each. The
// others are imported from the report downloaded from the gateway (CSV).
export const PAST_API: Record<string, { note: string }> = {
  razorpay: { note: "Captured payments, with settlement, refunds and disputes." },
  cashfree: { note: "Cashfree lists payments once they are settled, so the last few days may be missing." },
  payu: { note: "PayU sometimes refuses requests from servers. If it does, upload its report as CSV." },
  easebuzz: { note: "Needs the email of the Easebuzz account." },
  ccavenue: { note: "CCAvenue answers only from a server address it has registered. If it refuses, upload its report as CSV." },
  test: { note: "Five made-up past payments to try the steps with. No money moved." },
};
export const PAST_MAX_DAYS = 92;
