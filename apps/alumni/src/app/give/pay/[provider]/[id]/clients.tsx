"use client";
import { useEffect, useRef } from "react";

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src; s.async = true; s.onload = () => resolve(); s.onerror = () => reject(new Error("load"));
    document.head.appendChild(s);
  });
}

declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open(): void }; Cashfree?: (o: { mode: string }) => { checkout(o: Record<string, unknown>): void } } }

export function RazorpayCheckout(p: { keyId: string; orderId: string; paise: number; name: string; description: string; callbackUrl: string; backUrl: string; prefill: { name?: string; email?: string; contact?: string } }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadScript("https://checkout.razorpay.com/v1/checkout.js").then(() => {
      new window.Razorpay!({ key: p.keyId, amount: p.paise, currency: "INR", order_id: p.orderId, name: p.name, description: p.description,
        prefill: p.prefill, callback_url: p.callbackUrl, redirect: true, modal: { ondismiss: () => { window.location.href = p.backUrl; } } }).open();
    }).catch(() => { window.location.href = p.backUrl; });
  }, [p]);
  return <p className="text-[14px] text-cx-text-2">Opening the secure payment window. If nothing opens, <a className="font-medium text-cx-link hover:underline" href={p.backUrl}>go back</a> and try again.</p>;
}

export function CashfreeCheckout({ sessionId, mode, backUrl }: { sessionId: string; mode: "sandbox" | "production"; backUrl: string }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadScript("https://sdk.cashfree.com/js/v3/cashfree.js").then(() => window.Cashfree!({ mode }).checkout({ paymentSessionId: sessionId, redirectTarget: "_self" }))
      .catch(() => { window.location.href = backUrl; });
  }, [sessionId, mode, backUrl]);
  return <p className="text-[14px] text-cx-text-2">Opening the secure payment page. If nothing opens, <a className="font-medium text-cx-link hover:underline" href={backUrl}>go back</a> and try again.</p>;
}

export function PostForm({ action, fields }: { action: string; fields: Record<string, string> }) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { ref.current?.submit(); }, []);
  return (
    <form ref={ref} method="post" action={action}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <p className="text-[14px] text-cx-text-2">Taking you to the secure payment page. <button type="submit" className="font-medium text-cx-link hover:underline">Continue</button></p>
    </form>
  );
}
