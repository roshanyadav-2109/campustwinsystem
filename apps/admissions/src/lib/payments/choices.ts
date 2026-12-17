// Ported from CampusTwin (src/core/payments/choices.ts): the keys each hosted gateway needs (1060).
export type GatewayField = { name: string; label: string; secret: boolean; hint?: string };
export const GATEWAY_FIELDS: Record<string, GatewayField[]> = {
  payu: [
    { name: "key", label: "Merchant key", secret: false, hint: "PayU dashboard, Developers, API keys" },
    { name: "salt", label: "Salt (v1)", secret: true, hint: "The 32-character salt shown with the key" },
  ],
  cashfree: [
    { name: "app_id", label: "App ID (client id)", secret: false, hint: "Cashfree dashboard, Developers, API keys" },
    { name: "secret_key", label: "Secret key (client secret)", secret: true },
  ],
  ccavenue: [
    { name: "merchant_id", label: "Merchant ID", secret: false, hint: "CCAvenue dashboard, Settings, API keys" },
    { name: "access_code", label: "Access code", secret: false, hint: "The access code for this website's address" },
    { name: "working_key", label: "Working key", secret: true, hint: "The working key shown with that access code" },
  ],
  hdfc: [
    { name: "merchant_id", label: "Merchant ID", secret: false, hint: "Given by HDFC Bank with the SmartGateway account" },
    { name: "reseller_id", label: "Reseller ID", secret: false, hint: "Given by HDFC Bank (often hdfc_reseller)" },
    { name: "api_key", label: "API key", secret: true, hint: "SmartGateway dashboard, Settings, Security, API keys" },
  ],
  easebuzz: [
    { name: "key", label: "Merchant key", secret: false, hint: "Easebuzz dashboard, Settings, API keys" },
    { name: "salt", label: "Salt", secret: true },
  ],
};
