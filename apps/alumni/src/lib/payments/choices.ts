// Gateways an institution can choose (package D). Each takes its own keys; money goes straight to the institution.
// `field` is the non-secret merchant id kept in settings; the secret JSON goes to Vault.
export const GATEWAY_CHOICES: { id: string; label: string; modes: ("test" | "sandbox" | "live")[]; field?: string; fieldLabel?: string; secretLabel?: string; webhook: boolean; note: string }[] = [
  { id: "razorpay", label: "Razorpay", modes: ["sandbox", "live"], field: "key_id", fieldLabel: "Key id (rzp_test_... or rzp_live_...)", secretLabel: "Key secret", webhook: true, note: "UPI, cards, netbanking. Add the webhook URL below in your Razorpay dashboard (events: payment.captured, order.paid, refund.processed)." },
  { id: "payu", label: "PayU", modes: ["sandbox", "live"], field: "key", fieldLabel: "Merchant key", secretLabel: "Merchant salt", webhook: true, note: "Add the webhook URL below in PayU for payment and refund notices." },
  { id: "cashfree", label: "Cashfree", modes: ["sandbox", "live"], field: "app_id", fieldLabel: "App id", secretLabel: "Secret key", webhook: true, note: "Add the webhook URL below in Cashfree (payment success)." },
  { id: "paypal", label: "PayPal (alumni abroad)", modes: ["sandbox", "live"], field: "client_id", fieldLabel: "Client id", secretLabel: "Client secret", webhook: false, note: "Your PayPal business account must accept INR. Foreign donations are still refused unless the receipt issuer has an FCRA registration." },
  { id: "test", label: "Test gateway (no real money)", modes: ["test"], webhook: false, note: "Completes the whole flow without money. Nothing it records gets a receipt number." },
];
