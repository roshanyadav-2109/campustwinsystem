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
  { id: "test", label: "Test gateway (no real money)" },
];
export const PROVIDER_LABEL: Record<string, string> = Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label]));

export const FIELDS: Record<string, GatewayField[]> = {
  razorpay: [
    { name: "key_id", label: "Key ID", secret: false, hint: "Razorpay dashboard, Account and settings, API keys" },
    { name: "key_secret", label: "Key secret", secret: true },
    { name: "webhook_secret", label: "Webhook secret", secret: true, optional: true, hint: "The secret set on the webhook in Razorpay" },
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
  test: [],
};

export const ORDER_STATUS: Record<string, string> = {
  created: "Started", pending: "Bank processing", paid: "Paid", failed: "Failed", expired: "Abandoned", review: "Needs checking",
};
export const ENTITY_TYPES: [string, string][] = [
  ["trust", "Trust"], ["society", "Society"], ["company", "Company"], ["section8", "Section 8 company"], ["government", "Government"],
  ["proprietor", "Proprietor"], ["partnership", "Partnership"], ["other", "Other"],
];
