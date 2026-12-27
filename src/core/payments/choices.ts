// Shared by server and browser.
// Gateways an institution can choose. Those without a connector yet are
// connected by CampusTwin when the institution's merchant account is ready.
export const GATEWAY_CHOICES: { id: string; label: string }[] = [
  { id: "test", label: "Test gateway (no real money)" },
  { id: "billdesk", label: "BillDesk" },
  { id: "paytm", label: "Paytm" },
  { id: "razorpay", label: "Razorpay" },
  { id: "payu", label: "PayU" },
  { id: "cashfree", label: "Cashfree" },
  { id: "ccavenue", label: "CCAvenue" },
  { id: "easebuzz", label: "Easebuzz" },
  { id: "phonepe", label: "PhonePe" },
  { id: "hdfc", label: "HDFC SmartGateway" },
  { id: "icici", label: "ICICI Eazypay" },
  { id: "sbi", label: "SBI ePay" },
  { id: "sabpaisa", label: "SabPaisa" },
  { id: "instamojo", label: "Instamojo" },
];
export const CONNECTED = new Set(["test", "razorpay", "payu", "cashfree", "easebuzz", "ccavenue", "hdfc", "paytm", "sabpaisa", "instamojo"]);   // gateways with a connector built

// The keys each hosted gateway needs: public ones are kept in the gateway's settings, secret ones only in the vault.
export type GatewayField = { name: string; label: string; secret: boolean; hint?: string };
export const GATEWAY_FIELDS: Record<string, GatewayField[]> = {
  paytm: [
    { name: "merchant_id", label: "Merchant ID (MID)", secret: false, hint: "Paytm dashboard, Developer settings, API keys" },
    { name: "merchant_key", label: "Merchant key", secret: true, hint: "The 16-character key shown with the MID" },
  ],
  sabpaisa: [
    { name: "merchant_id", label: "Client code (merchant ID)", secret: false, hint: "Given by SabPaisa; also in its dashboard" },
    { name: "api_key", label: "API key", secret: true, hint: "SabPaisa dashboard (PG 3.0 keys)" },
    { name: "secret_key", label: "Secret key", secret: true, hint: "Shown with the API key" },
  ],
  instamojo: [
    { name: "client_id", label: "Client ID", secret: false, hint: "instamojo.com/integrations, API credentials" },
    { name: "client_secret", label: "Client secret", secret: true, hint: "Shown with the client ID" },
  ],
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
