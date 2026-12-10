"use client";
import { useActionState } from "react";
import { itWebhookSecret } from "./actions";
import { Submit } from "@/components/action-form";
import { btnGhost, btnQuiet } from "@/components/ui";

// Razorpay's webhook secret, made by Finance and shown once (as on the fee office's gateways page).
export function ItWebhookSecret({ id, saved, hint }: { id: number; saved: boolean; hint?: string }) {
  const [state, run] = useActionState(itWebhookSecret, null);
  if (state?.secret) {
    return (
      <div className="mt-3 rounded-[6px] border border-cx-line p-3">
        <p className="text-[13px] font-medium">Webhook secret: copy it into Razorpay now. It is not shown again.</p>
        <code className="mt-2 block break-all rounded-[4px] bg-cx-raised px-2 py-1.5 text-[12.5px]" aria-label="Webhook secret">{state.secret}</code>
      </div>
    );
  }
  return (
    <form action={run} className="mt-3 flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="fresh" value={saved ? "1" : "0"} />
      <span className="text-[12.5px] text-cx-muted">{saved ? `Webhook secret saved${hint ? `, ends ${hint}` : ""}.` : "No webhook secret yet."}</span>
      <Submit className={saved ? btnQuiet : btnGhost} pending="Making">{saved ? "Make a new webhook secret" : "Make the webhook secret"}</Submit>
      {state?.error && <p role="alert" className="w-full text-[13px] text-cx-bad">{state.error}</p>}
    </form>
  );
}
