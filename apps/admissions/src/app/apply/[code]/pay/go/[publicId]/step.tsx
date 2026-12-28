"use client";
import { useEffect, useRef } from "react";
import type { Step } from "@/lib/payments/hosted";

// Sends the payer on to the gateway: an auto-submitted form, a redirect, or Cashfree's own checkout script.
export function GoStep({ step }: { step: Step }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (step.kind === "post") form.current?.submit();
    else if (step.kind === "redirect") window.location.assign(step.url);
    else if (step.kind === "cashfree") {
      const s = document.createElement("script");
      s.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
      s.onload = () => {
        const cf = (window as unknown as { Cashfree?: (o: { mode: string }) => { checkout: (o: { paymentSessionId: string; redirectTarget: string }) => void } }).Cashfree;
        cf?.({ mode: step.mode }).checkout({ paymentSessionId: step.sessionId, redirectTarget: "_self" });
      };
      document.body.appendChild(s);
    }
  }, [step]);
  if (step.kind !== "post") return <p className="text-[14px] text-cx-text-2">Taking you to the payment page...</p>;
  return (
    <form ref={form} method="POST" action={step.action}>
      {Object.entries(step.fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <p className="text-[14px] text-cx-text-2">Taking you to the payment page...</p>
      <noscript><button type="submit" className="font-medium text-cx-link underline">Continue to payment</button></noscript>
    </form>
  );
}
