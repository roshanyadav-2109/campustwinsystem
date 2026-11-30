import "server-only";

// Online payment (Razorpay) is built but OFF until the owner opens a merchant
// account. It turns on only when HR_RAZORPAY=1 and the three secrets are set
// (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET). With the
// switch off, no page shows a pay button and the webhook answers 404; invoices
// are raised and marked paid by hand from the console.
export const razorpayOn = () =>
  process.env.HR_RAZORPAY === "1" && !!process.env.RAZORPAY_KEY_ID && !!process.env.RAZORPAY_KEY_SECRET && !!process.env.RAZORPAY_WEBHOOK_SECRET;

export async function createOrder(amountPaise: number, receipt: string, invoiceId: number): Promise<{ id: string } | { error: string }> {
  const auth = btoa(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`);
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40), notes: { invoice_id: String(invoiceId) } }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { description?: string } };
  if (!res.ok || !body.id) return { error: body.error?.description ?? "The payment provider did not accept the request." };
  return { id: body.id };
}

// The provider signs the raw body with the webhook secret (HMAC-SHA256, hex).
export async function verifySignature(rawBody: string, signature: string | null): Promise<boolean> {
  if (!signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(process.env.RAZORPAY_WEBHOOK_SECRET ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
