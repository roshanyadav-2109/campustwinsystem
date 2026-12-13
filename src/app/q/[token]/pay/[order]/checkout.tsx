"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open(): void } } }

// Razorpay's checkout over our page. Its success message goes to our server, which checks the signature and reads the
// payment from Razorpay before recording it (the webhook records it too if this page is closed early).
export function RazorpayCheckout({ keyId, orderId, amount, email, doneUrl, back }: { keyId: string; orderId: string; amount: number; email: string; doneUrl: string; back: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function pay() {
    setMsg(null); setBusy(true);
    if (!window.Razorpay) {
      await new Promise<void>((ok, fail) => { const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => ok(); s.onerror = () => fail(); document.head.appendChild(s); })
        .catch(() => setMsg("Could not load the payment window."));
    }
    setBusy(false);
    if (!window.Razorpay) return;
    new window.Razorpay({
      key: keyId, order_id: orderId, amount, currency: "INR", name: "CampusTwin", prefill: { email },
      handler: async (r: Record<string, string>) => {
        setMsg("Checking the payment");
        const res = await fetch(doneUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(r) });
        const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (j.ok) router.push(`${back}?m=paid`); else setMsg(j.error ?? "We could not confirm the payment yet. It will show once Razorpay tells us.");
      },
    }).open();
  }
  return (
    <div className="mt-5 space-y-2">
      <button type="button" onClick={pay} disabled={busy} className="inline-flex h-10 items-center rounded-md bg-cx-text px-4 text-[14px] font-medium text-white hover:bg-black disabled:opacity-50">Pay now</button>
      {msg && <p role="status" className="text-[13.5px] text-cx-text-2">{msg}</p>}
    </div>
  );
}
