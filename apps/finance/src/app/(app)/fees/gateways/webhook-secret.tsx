"use client";
import { useActionState } from "react";
import { makeWebhookSecret } from "../online-actions";
import { Submit } from "@/components/action-form";
import { btnGhost, btnQuiet } from "@/components/ui";

// Razorpay's webhook secret (0865): made by Finance, saved in the vault and shown here once to paste into Razorpay
// (Settings, Webhooks). It stays on screen until the page is left, so it can be copied.
export function WebhookSecret({ id, saved, hint, name = "Razorpay", what = "Webhook secret" }: { id: number; saved: boolean; hint?: string; name?: string; what?: string }) {
  const [state, run] = useActionState(makeWebhookSecret, null);
  if (state?.secret) {
    return (
      <div className="mt-3 rounded-[6px] border border-cx-line p-3">
        <p className="text-[13px] font-medium">{what}: copy it into {name} now. It is not shown again.</p>
        <code className="mt-2 block break-all rounded-[4px] bg-cx-raised px-2 py-1.5 text-[12.5px]" aria-label={what}>{state.secret}</code>
      </div>
    );
  }
  return (
    <form action={run} className="mt-3 flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="fresh" value={saved ? "1" : "0"} />
      <span className="text-[12.5px] text-cx-muted">{saved ? `${what} saved${hint ? `, ends ${hint}` : ""}.` : `No ${what.toLowerCase()} yet.`}</span>
      <Submit className={saved ? btnQuiet : btnGhost} pending="Making">{saved ? `Make a new ${what.toLowerCase()}` : `Make the ${what.toLowerCase()}`}</Submit>
      {state?.error && <p role="alert" className="w-full text-[13px] text-cx-bad">{state.error}</p>}
    </form>
  );
}
