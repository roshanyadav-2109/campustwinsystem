"use client";
import { useState, useTransition } from "react";
import { btnPrimary } from "@/components/ui";
import { startOnlinePayment } from "./actions";

declare global {
  interface Window { Razorpay?: new (o: Record<string, unknown>) => { open(): void } }
}

// Shown only while online payment is switched on. Opens the provider's checkout;
// the invoice is marked paid by the provider's signed message, not by this page.
export function PayButton({ invoiceId }: { invoiceId: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  function pay() {
    setMsg(null);
    start(async () => {
      const r = await startOnlinePayment(invoiceId);
      if ("error" in r) return setMsg(r.error);
      if (!window.Razorpay) {
        await new Promise<void>((ok, fail) => {
          const s = document.createElement("script");
          s.src = "https://checkout.razorpay.com/v1/checkout.js";
          s.onload = () => ok();
          s.onerror = () => fail();
          document.head.appendChild(s);
        }).catch(() => setMsg("Could not load the payment window."));
      }
      if (!window.Razorpay) return;
      new window.Razorpay({
        key: r.key, order_id: r.orderId, amount: r.amount, currency: "INR", name: r.name, prefill: { email: r.email ?? "" },
        handler: () => { setMsg("Payment received. This page updates in a moment."); setTimeout(() => window.location.reload(), 4000); },
      }).open();
    });
  }
  return (
    <span>
      <button type="button" onClick={pay} disabled={pending} className={btnPrimary}>{pending ? "Opening" : "Pay online"}</button>
      {msg && <span role="status" className="ml-2 text-[12.5px] text-cx-text-2">{msg}</span>}
    </span>
  );
}
