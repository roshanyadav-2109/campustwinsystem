"use client";
import { useRef, useState } from "react";
import Script from "next/script";

declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open(): void; on(e: string, f: () => void): void } } }

// Opens Razorpay's own checkout. On success the three values it returns are posted to our page, which checks them again (never trusts the browser).
export function RazorpayCheckout({ action, keyId, orderId, amountPaise, name, description, prefill, back }: {
  action: string; keyId: string; orderId: string; amountPaise: number; name: string; description: string; prefill: { name?: string; email?: string; contact?: string }; back: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState("");
  const pay = useRef<HTMLInputElement>(null), ord = useRef<HTMLInputElement>(null), sig = useRef<HTMLInputElement>(null);

  function open() {
    setErr("");
    if (!window.Razorpay) { setErr("The payment window could not load. Check your connection and try again."); return; }
    const rz = new window.Razorpay({
      key: keyId, order_id: orderId, amount: amountPaise, currency: "INR", name, description, prefill,
      handler: (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
        if (pay.current) pay.current.value = r.razorpay_payment_id;
        if (ord.current) ord.current.value = r.razorpay_order_id;
        if (sig.current) sig.current.value = r.razorpay_signature;
        form.current?.submit();
      },
      modal: { ondismiss: () => setErr("The payment was not completed.") },
    });
    rz.open();
  }

  return (
    <div>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" onReady={() => setReady(true)} />
      <form ref={form} method="post" action={action}>
        <input ref={pay} type="hidden" name="razorpay_payment_id" /><input ref={ord} type="hidden" name="razorpay_order_id" /><input ref={sig} type="hidden" name="razorpay_signature" />
      </form>
      <div className="flex gap-2">
        <button type="button" onClick={open} disabled={!ready} className="inline-flex h-8 items-center rounded-md bg-cx-text px-3 text-[13px] font-medium text-white hover:bg-black disabled:opacity-50">Pay now</button>
        <a href={back} className="inline-flex h-8 items-center rounded-md border border-cx-line-strong bg-cx-card px-3 text-[13px] font-medium text-cx-text hover:bg-cx-raised">Back</a>
      </div>
      {err && <p role="alert" className="mt-2 text-[13px] text-cx-bad">{err}</p>}
    </div>
  );
}
